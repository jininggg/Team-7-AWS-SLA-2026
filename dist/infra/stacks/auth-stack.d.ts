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
export declare class AuthStack extends cdk.Stack {
    /** The Cognito User Pool for RouteGuard users */
    readonly userPool: cognito.UserPool;
    /** The app client used by mobile/web frontends */
    readonly userPoolClient: cognito.UserPoolClient;
    /** The REST API that fronts all Lambda services */
    readonly api: apigateway.RestApi;
    /** The Cognito authorizer attached to protected routes */
    readonly authorizer: apigateway.CognitoUserPoolsAuthorizer;
    constructor(scope: Construct, id: string, props?: cdk.StackProps);
}
