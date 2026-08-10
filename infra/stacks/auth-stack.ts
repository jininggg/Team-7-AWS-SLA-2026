import * as cdk from "aws-cdk-lib";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as apigateway from "aws-cdk-lib/aws-apigateway";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as path from "path";
import { Construct } from "constructs";

/**
 * AuthStack provisions the AWS Cognito User Pool, App Client, API Gateway
 * REST API with a Cognito authorizer, the User Profiles DynamoDB table,
 * post-confirmation Lambda trigger, and caregiver management endpoint.
 *
 * Requirements addressed:
 *  - 7.1: Authenticate users via AWS Cognito
 *  - 7.2: Deny access and redirect to login on auth failure / expired session
 *  - 7.3: Create User_Profile on registration linked to Cognito identity
 *  - 7.4: Validate caregiver contacts (E.164 phone or email)
 *  - 7.5: Return field-level errors on invalid caregiver contact
 *  - 7.6: Max 3 caregivers per user
 *  - 7.7: Reject additions beyond the caregiver limit
 */
export class AuthStack extends cdk.Stack {
  /** The Cognito User Pool for RouteGuard users */
  public readonly userPool: cognito.UserPool;
  /** The app client used by mobile/web frontends */
  public readonly userPoolClient: cognito.UserPoolClient;
  /** The REST API that fronts all Lambda services */
  public readonly api: apigateway.RestApi;
  /** The Cognito authorizer attached to protected routes */
  public readonly authorizer: apigateway.CognitoUserPoolsAuthorizer;
  /** The User Profiles DynamoDB table */
  public readonly userProfilesTable: dynamodb.Table;

  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ─── DynamoDB: User Profiles Table ───────────────────────────────────────────
    this.userProfilesTable = new dynamodb.Table(this, "UserProfilesTable", {
      tableName: "routeguard-user-profiles",
      partitionKey: { name: "userId", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY, // MVP
    });

    // ─── Lambda: Post-Confirmation Trigger ───────────────────────────────────────
    const postConfirmationFn = new lambda.Function(this, "PostConfirmationFn", {
      functionName: "routeguard-post-confirmation",
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: "index.handler",
      code: lambda.Code.fromAsset(
        path.join(__dirname, "../../src/lambdas/post-confirmation")
      ),
      environment: {
        USER_PROFILES_TABLE: this.userProfilesTable.tableName,
      },
      timeout: cdk.Duration.seconds(10),
      memorySize: 256,
    });
    this.userProfilesTable.grantWriteData(postConfirmationFn);

    // ─── Lambda: Route Management ───────────────────────────────────────────────
    const routeManagementFn = new lambda.Function(this, "RouteManagementFn", {
      functionName: "routeguard-route-management",
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: "index.handler",
      code: lambda.Code.fromAsset(
        path.join(__dirname, "../../src/lambdas/user-route-management")
      ),
      environment: {
        USER_PROFILES_TABLE: this.userProfilesTable.tableName,
      },
      timeout: cdk.Duration.seconds(10),
      memorySize: 256,
    });
    this.userProfilesTable.grantReadWriteData(routeManagementFn);

    // ─── Lambda: Caregiver Management ────────────────────────────────────────────
    const caregiverManagementFn = new lambda.Function(this, "CaregiverManagementFn", {
      functionName: "routeguard-caregiver-management",
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: "index.handler",
      code: lambda.Code.fromAsset(
        path.join(__dirname, "../../src/lambdas/caregiver-management")
      ),
      environment: {
        USER_PROFILES_TABLE: this.userProfilesTable.tableName,
      },
      timeout: cdk.Duration.seconds(10),
      memorySize: 256,
    });
    this.userProfilesTable.grantReadWriteData(caregiverManagementFn);

    // ─── Cognito User Pool ───────────────────────────────────────────────────────
    this.userPool = new cognito.UserPool(this, "RouteGuardUserPool", {
      userPoolName: "routeguard-users",
      selfSignUpEnabled: true,
      signInAliases: {
        email: true,
        phone: true,
      },
      autoVerify: {
        email: true,
        phone: true,
      },
      standardAttributes: {
        email: { required: true, mutable: true },
        phoneNumber: { required: false, mutable: true },
      },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      lambdaTriggers: {
        postConfirmation: postConfirmationFn,
      },
      removalPolicy: cdk.RemovalPolicy.DESTROY, // MVP
    });

    // ─── User Pool Client (for mobile app and web dashboard) ─────────────────────
    this.userPoolClient = this.userPool.addClient("RouteGuardAppClient", {
      userPoolClientName: "routeguard-app-client",
      authFlows: {
        userPassword: true,
        userSrp: true,
      },
      preventUserExistenceErrors: true,
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(30),
    });

    // ─── API Gateway REST API ────────────────────────────────────────────────────
    this.api = new apigateway.RestApi(this, "RouteGuardApi", {
      restApiName: "RouteGuard API",
      description: "RouteGuard REST API for disruption alerts, route management, and SOS",
      deployOptions: {
        stageName: "v1",
        throttlingRateLimit: 100,
        throttlingBurstLimit: 200,
      },
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: [
          "Content-Type",
          "Authorization",
          "X-Amz-Date",
          "X-Api-Key",
        ],
      },
    });

    // ─── Cognito Authorizer ──────────────────────────────────────────────────────
    this.authorizer = new apigateway.CognitoUserPoolsAuthorizer(
      this,
      "RouteGuardAuthorizer",
      {
        cognitoUserPools: [this.userPool],
        authorizerName: "routeguard-cognito-authorizer",
        identitySource: "method.request.header.Authorization",
      }
    );

    // ─── Define Protected Endpoints ──────────────────────────────────────────────
    const protectedMethodOptions: apigateway.MethodOptions = {
      authorizationType: apigateway.AuthorizationType.COGNITO,
      authorizer: this.authorizer,
    };

    // Mock integration placeholder — Lambda integrations wired in Task 11.1
    const mockIntegration = new apigateway.MockIntegration({
      integrationResponses: [
        {
          statusCode: "200",
          responseTemplates: {
            "application/json": JSON.stringify({ message: "not yet implemented" }),
          },
        },
      ],
      requestTemplates: {
        "application/json": '{"statusCode": 200}',
      },
    });

    // Caregiver management integration — live Lambda
    const caregiverIntegration = new apigateway.LambdaIntegration(caregiverManagementFn);

    // Health check — unprotected
    const healthResource = this.api.root.addResource("health");
    healthResource.addMethod("GET", mockIntegration, {
      authorizationType: apigateway.AuthorizationType.NONE,
    });

    // ── Profile endpoints ────────────────────────────────────────────────────────
    const profile = this.api.root.addResource("profile");
    const caregivers = profile.addResource("caregivers");
    // PUT /profile/caregivers — update caregiver list
    caregivers.addMethod("PUT", caregiverIntegration, protectedMethodOptions);
    // GET /profile/caregivers — get caregiver list
    caregivers.addMethod("GET", caregiverIntegration, protectedMethodOptions);

    // ── Disruptions endpoints ────────────────────────────────────────────────────
    const disruptions = this.api.root.addResource("disruptions");
    disruptions.addMethod("POST", mockIntegration, protectedMethodOptions);
    disruptions.addMethod("GET", mockIntegration, protectedMethodOptions);

    const disruptionById = disruptions.addResource("{disruptionId}");
    const resolveResource = disruptionById.addResource("resolve");
    resolveResource.addMethod("PUT", mockIntegration, protectedMethodOptions);

    // ── Routes endpoints ─────────────────────────────────────────────────────────
    const routeIntegration = new apigateway.LambdaIntegration(routeManagementFn);

    const routes = this.api.root.addResource("routes");
    routes.addMethod("POST", routeIntegration, protectedMethodOptions);
    routes.addMethod("GET", routeIntegration, protectedMethodOptions);

    const routesSearch = routes.addResource("search");
    routesSearch.addMethod("GET", mockIntegration, protectedMethodOptions);

    const routeById = routes.addResource("{routeId}");
    routeById.addMethod("DELETE", routeIntegration, protectedMethodOptions);

    const riskScores = routeById.addResource("risk-scores");
    riskScores.addMethod("GET", mockIntegration, protectedMethodOptions);

    // ── SOS endpoint ─────────────────────────────────────────────────────────────
    const sos = this.api.root.addResource("sos");
    sos.addMethod("POST", mockIntegration, protectedMethodOptions);

    // ─── Stack Outputs ───────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, "UserPoolId", {
      value: this.userPool.userPoolId,
      description: "Cognito User Pool ID",
      exportName: "RouteGuard-UserPoolId",
    });

    new cdk.CfnOutput(this, "UserPoolClientId", {
      value: this.userPoolClient.userPoolClientId,
      description: "Cognito User Pool Client ID",
      exportName: "RouteGuard-UserPoolClientId",
    });

    new cdk.CfnOutput(this, "ApiEndpoint", {
      value: this.api.url,
      description: "API Gateway endpoint URL",
      exportName: "RouteGuard-ApiEndpoint",
    });

    new cdk.CfnOutput(this, "UserProfilesTableName", {
      value: this.userProfilesTable.tableName,
      description: "User Profiles DynamoDB table name",
      exportName: "RouteGuard-UserProfilesTableName",
    });
  }
}
