import * as cdk from "aws-cdk-lib";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as apigateway from "aws-cdk-lib/aws-apigateway";
import { Construct } from "constructs";

/**
 * AuthStack provisions the AWS Cognito User Pool, App Client, and API Gateway
 * REST API with a Cognito authorizer attached to all protected endpoints.
 *
 * Requirements addressed:
 *  - 7.1: Authenticate users via AWS Cognito
 *  - 7.2: Deny access and redirect to login on auth failure / expired session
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

  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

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
      removalPolicy: cdk.RemovalPolicy.DESTROY, // MVP — not production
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
    // Common method options requiring Cognito auth
    const protectedMethodOptions: apigateway.MethodOptions = {
      authorizationType: apigateway.AuthorizationType.COGNITO,
      authorizer: this.authorizer,
    };

    // Mock integration placeholder — Lambda integrations will be wired in Task 11.1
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

    // Health check — unprotected
    const healthResource = this.api.root.addResource("health");
    healthResource.addMethod("GET", mockIntegration, {
      authorizationType: apigateway.AuthorizationType.NONE,
    });

    // ── Disruptions endpoints ────────────────────────────────────────────────────
    const disruptions = this.api.root.addResource("disruptions");
    // POST /disruptions
    disruptions.addMethod("POST", mockIntegration, protectedMethodOptions);
    // GET /disruptions?status=active
    disruptions.addMethod("GET", mockIntegration, protectedMethodOptions);

    // PUT /disruptions/{disruptionId}/resolve
    const disruptionById = disruptions.addResource("{disruptionId}");
    const resolveResource = disruptionById.addResource("resolve");
    resolveResource.addMethod("PUT", mockIntegration, protectedMethodOptions);

    // ── Routes endpoints ─────────────────────────────────────────────────────────
    const routes = this.api.root.addResource("routes");
    // POST /routes
    routes.addMethod("POST", mockIntegration, protectedMethodOptions);
    // GET /routes
    routes.addMethod("GET", mockIntegration, protectedMethodOptions);

    // GET /routes/search
    const routesSearch = routes.addResource("search");
    routesSearch.addMethod("GET", mockIntegration, protectedMethodOptions);

    // DELETE /routes/{routeId}
    const routeById = routes.addResource("{routeId}");
    routeById.addMethod("DELETE", mockIntegration, protectedMethodOptions);

    // GET /routes/{routeId}/risk-scores
    const riskScores = routeById.addResource("risk-scores");
    riskScores.addMethod("GET", mockIntegration, protectedMethodOptions);

    // ── SOS endpoint ─────────────────────────────────────────────────────────────
    const sos = this.api.root.addResource("sos");
    // POST /sos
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
  }
}
