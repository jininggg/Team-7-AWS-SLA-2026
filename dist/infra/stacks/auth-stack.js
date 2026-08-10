"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthStack = void 0;
const cdk = __importStar(require("aws-cdk-lib"));
const cognito = __importStar(require("aws-cdk-lib/aws-cognito"));
const apigateway = __importStar(require("aws-cdk-lib/aws-apigateway"));
/**
 * AuthStack provisions the AWS Cognito User Pool, App Client, and API Gateway
 * REST API with a Cognito authorizer attached to all protected endpoints.
 *
 * Requirements addressed:
 *  - 7.1: Authenticate users via AWS Cognito
 *  - 7.2: Deny access and redirect to login on auth failure / expired session
 */
class AuthStack extends cdk.Stack {
    constructor(scope, id, props) {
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
        this.authorizer = new apigateway.CognitoUserPoolsAuthorizer(this, "RouteGuardAuthorizer", {
            cognitoUserPools: [this.userPool],
            authorizerName: "routeguard-cognito-authorizer",
            identitySource: "method.request.header.Authorization",
        });
        // ─── Define Protected Endpoints ──────────────────────────────────────────────
        // Common method options requiring Cognito auth
        const protectedMethodOptions = {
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
exports.AuthStack = AuthStack;
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiYXV0aC1zdGFjay5qcyIsInNvdXJjZVJvb3QiOiIiLCJzb3VyY2VzIjpbIi4uLy4uLy4uL2luZnJhL3N0YWNrcy9hdXRoLXN0YWNrLnRzIl0sIm5hbWVzIjpbXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7O0FBQUEsaURBQW1DO0FBQ25DLGlFQUFtRDtBQUNuRCx1RUFBeUQ7QUFHekQ7Ozs7Ozs7R0FPRztBQUNILE1BQWEsU0FBVSxTQUFRLEdBQUcsQ0FBQyxLQUFLO0lBVXRDLFlBQVksS0FBZ0IsRUFBRSxFQUFVLEVBQUUsS0FBc0I7UUFDOUQsS0FBSyxDQUFDLEtBQUssRUFBRSxFQUFFLEVBQUUsS0FBSyxDQUFDLENBQUM7UUFFeEIsZ0ZBQWdGO1FBQ2hGLElBQUksQ0FBQyxRQUFRLEdBQUcsSUFBSSxPQUFPLENBQUMsUUFBUSxDQUFDLElBQUksRUFBRSxvQkFBb0IsRUFBRTtZQUMvRCxZQUFZLEVBQUUsa0JBQWtCO1lBQ2hDLGlCQUFpQixFQUFFLElBQUk7WUFDdkIsYUFBYSxFQUFFO2dCQUNiLEtBQUssRUFBRSxJQUFJO2dCQUNYLEtBQUssRUFBRSxJQUFJO2FBQ1o7WUFDRCxVQUFVLEVBQUU7Z0JBQ1YsS0FBSyxFQUFFLElBQUk7Z0JBQ1gsS0FBSyxFQUFFLElBQUk7YUFDWjtZQUNELGtCQUFrQixFQUFFO2dCQUNsQixLQUFLLEVBQUUsRUFBRSxRQUFRLEVBQUUsSUFBSSxFQUFFLE9BQU8sRUFBRSxJQUFJLEVBQUU7Z0JBQ3hDLFdBQVcsRUFBRSxFQUFFLFFBQVEsRUFBRSxLQUFLLEVBQUUsT0FBTyxFQUFFLElBQUksRUFBRTthQUNoRDtZQUNELGNBQWMsRUFBRTtnQkFDZCxTQUFTLEVBQUUsQ0FBQztnQkFDWixnQkFBZ0IsRUFBRSxJQUFJO2dCQUN0QixnQkFBZ0IsRUFBRSxJQUFJO2dCQUN0QixhQUFhLEVBQUUsSUFBSTtnQkFDbkIsY0FBYyxFQUFFLEtBQUs7YUFDdEI7WUFDRCxlQUFlLEVBQUUsT0FBTyxDQUFDLGVBQWUsQ0FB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LEVBQUUsc0JBQXNCLENBQUMsQ0FBQztRQUVyRSxnRkFBZ0Y7UUFDaEYsTUFBTSxHQUFHLEdBQUcsSUFBSSxDQUFDLEdBQUcsQ0FBQyxJQUFJLENBQUMsV0FBVyxDQUFDLEtBQUssQ0FBQyxDQUFDO1FBQzdDLFlBQVk7UUFDWixHQUFHLENBQUMsU0FBUyxDQUFDLE1BQU0sRUFBRSxlQUFlLEVBQUUsc0JBQXNCLENBQUMsQ0FBQztRQUUvRCxnRkFBZ0Y7UUFDaEYsSUFBSSxHQUFHLENBQUMsU0FBUyxDQUFDLElBQUksRUFBRSxZQUFZLEVBQUU7WUFDcEMsS0FBSyxFQUFFLElBQUksQ0FBQyxRQUFRLENBQUMsVUFBVTtZQUMvQixXQUFXLEVBQUUsc0JBQXNCO1lBQ25DLFVBQVUsRUFBRSx1QkFBdUI7U0FDcEMsQ0FBQyxDQUFDO1FBRUgsSUFBSSxHQUFHLENBQUMsU0FBUyxDQUFDLElBQUksRUFBRSxrQkFBa0IsRUFBRTtZQUMxQyxLQUFLLEVBQUUsSUFBSSxDQUFDLGNBQWMsQ0FBQyxnQkFBZ0I7WUFDM0MsV0FBVyxFQUFFLDZCQUE2QjtZQUMxQyxVQUFVLEVBQUUsNkJBQTZCO1NBQzFDLENBQUMsQ0FBQztRQUVILElBQUksR0FBRyxDQUFDLFNBQVMsQ0FBQyxJQUFJLEVBQUUsYUFBYSxFQUFFO1lBQ3JDLEtBQUssRUFBRSxJQUFJLENBQUMsR0FBRyxDQUFDLEdBQUc7WUFDbkIsV0FBVyxFQUFFLDBCQUEwQjtZQUN2QyxVQUFVLEVBQUUsd0JBQXdCO1NBQ3JDLENBQUMsQ0FBQztJQUNMLENBQUM7Q0FDRjtBQXhLRCw4QkF3S0MiLCJzb3VyY2VzQ29udGVudCI6WyJpbXBvcnQgKiBhcyBjZGsgZnJvbSBcImF3cy1jZGstbGliXCI7XHJcbmltcG9ydCAqIGFzIGNvZ25pdG8gZnJvbSBcImF3cy1jZGstbGliL2F3cy1jb2duaXRvXCI7XHJcbmltcG9ydCAqIGFzIGFwaWdhdGV3YXkgZnJvbSBcImF3cy1jZGstbGliL2F3cy1hcGlnYXRld2F5XCI7XHJcbmltcG9ydCB7IENvbnN0cnVjdCB9IGZyb20gXCJjb25zdHJ1Y3RzXCI7XHJcblxyXG4vKipcclxuICogQXV0aFN0YWNrIHByb3Zpc2lvbnMgdGhlIEFXUyBDb2duaXRvIFVzZXIgUG9vbCwgQXBwIENsaWVudCwgYW5kIEFQSSBHYXRld2F5XHJcbiAqIFJFU1QgQVBJIHdpdGggYSBDb2duaXRvIGF1dGhvcml6ZXIgYXR0YWNoZWQgdG8gYWxsIHByb3RlY3RlZCBlbmRwb2ludHMuXHJcbiAqXHJcbiAqIFJlcXVpcmVtZW50cyBhZGRyZXNzZWQ6XHJcbiAqICAtIDcuMTogQXV0aGVudGljYXRlIHVzZXJzIHZpYSBBV1MgQ29nbml0b1xyXG4gKiAgLSA3LjI6IERlbnkgYWNjZXNzIGFuZCByZWRpcmVjdCB0byBsb2dpbiBvbiBhdXRoIGZhaWx1cmUgLyBleHBpcmVkIHNlc3Npb25cclxuICovXHJcbmV4cG9ydCBjbGFzcyBBdXRoU3RhY2sgZXh0ZW5kcyBjZGsuU3RhY2sge1xyXG4gIC8qKiBUaGUgQ29nbml0byBVc2VyIFBvb2wgZm9yIFJvdXRlR3VhcmQgdXNlcnMgKi9cclxuICBwdWJsaWMgcmVhZG9ubHkgdXNlclBvb2w6IGNvZ25pdG8uVXNlclBvb2w7XHJcbiAgLyoqIFRoZSBhcHAgY2xpZW50IHVzZWQgYnkgbW9iaWxlL3dlYiBmcm9udGVuZHMgKi9cclxuICBwdWJsaWMgcmVhZG9ubHkgdXNlclBvb2xDbGllbnQ6IGNvZ25pdG8uVXNlclBvb2xDbGllbnQ7XHJcbiAgLyoqIFRoZSBSRVNUIEFQSSB0aGF0IGZyb250cyBhbGwgTGFtYmRhIHNlcnZpY2VzICovXHJcbiAgcHVibGljIHJlYWRvbmx5IGFwaTogYXBpZ2F0ZXdheS5SZXN0QXBpO1xyXG4gIC8qKiBUaGUgQ29nbml0byBhdXRob3JpemVyIGF0dGFjaGVkIHRvIHByb3RlY3RlZCByb3V0ZXMgKi9cclxuICBwdWJsaWMgcmVhZG9ubHkgYXV0aG9yaXplcjogYXBpZ2F0ZXdheS5Db2duaXRvVXNlclBvb2xzQXV0aG9yaXplcjtcclxuXHJcbiAgY29uc3RydWN0b3Ioc2NvcGU6IENvbnN0cnVjdCwgaWQ6IHN0cmluZywgcHJvcHM/OiBjZGsuU3RhY2tQcm9wcykge1xyXG4gICAgc3VwZXIoc2NvcGUsIGlkLCBwcm9wcyk7XHJcblxyXG4gICAgLy8g4pSA4pSA4pSAIENvZ25pdG8gVXNlciBQb29sIOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgFxyXG4gICAgdGhpcy51c2VyUG9vbCA9IG5ldyBjb2duaXRvLlVzZXJQb29sKHRoaXMsIFwiUm91dGVHdWFyZFVzZXJQb29sXCIsIHtcclxuICAgICAgdXNlclBvb2xOYW1lOiBcInJvdXRlZ3VhcmQtdXNlcnNcIixcclxuICAgICAgc2VsZlNpZ25VcEVuYWJsZWQ6IHRydWUsXHJcbiAgICAgIHNpZ25JbkFsaWFzZXM6IHtcclxuICAgICAgICBlbWFpbDogdHJ1ZSxcclxuICAgICAgICBwaG9uZTogdHJ1ZSxcclxuICAgICAgfSxcclxuICAgICAgYXV0b1ZlcmlmeToge1xyXG4gICAgICAgIGVtYWlsOiB0cnVlLFxyXG4gICAgICAgIHBob25lOiB0cnVlLFxyXG4gICAgICB9LFxyXG4gICAgICBzdGFuZGFyZEF0dHJpYnV0ZXM6IHtcclxuICAgICAgICBlbWFpbDogeyByZXF1aXJlZDogdHJ1ZSwgbXV0YWJsZTogdHJ1ZSB9LFxyXG4gICAgICAgIHBob25lTnVtYmVyOiB7IHJlcXVpcmVkOiBmYWxzZSwgbXV0YWJsZTogdHJ1ZSB9LFxyXG4gICAgICB9LFxyXG4gICAgICBwYXNzd29yZFBvbGljeToge1xyXG4gICAgICAgIG1pbkxlbmd0aDogOCxcclxuICAgICAgICByZXF1aXJlTG93ZXJjYXNlOiB0cnVlLFxyXG4gICAgICAgIHJlcXVpcmVVcHBlcmNhc2U6IHRydWUsXHJcbiAgICAgICAgcmVxdWlyZURpZ2l0czogdHJ1ZSxcclxuICAgICAgICByZXF1aXJlU3ltYm9sczogZmFsc2UsXHJcbiAgICAgIH0sXHJcbiAgICAgIGFjY291bnRSZWNvdmVyeTogY29nbml0by5BY2NvdW50UmVjb3ZlcnkuRU1BSUxfT05MWSxcclxuICAgICAgcmVtb3ZhbFBvbGljeTogY2RrLlJlbW92YWxQb2xpY3kuREVTVFJPWSwgLy8gTVZQIOKAlCBub3QgcHJvZHVjdGlvblxyXG4gICAgfSk7XHJcblxyXG4gICAgLy8g4pSA4pSA4pSAIFVzZXIgUG9vbCBDbGllbnQgKGZvciBtb2JpbGUgYXBwIGFuZCB3ZWIgZGFzaGJvYXJkKSDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIBcclxuICAgIHRoaXMudXNlclBvb2xDbGllbnQgPSB0aGlzLnVzZXJQb29sLmFkZENsaWVudChcIlJvdXRlR3VhcmRBcHBDbGllbnRcIiwge1xyXG4gICAgICB1c2VyUG9vbENsaWVudE5hbWU6IFwicm91dGVndWFyZC1hcHAtY2xpZW50XCIsXHJcbiAgICAgIGF1dGhGbG93czoge1xyXG4gICAgICAgIHVzZXJQYXNzd29yZDogdHJ1ZSxcclxuICAgICAgICB1c2VyU3JwOiB0cnVlLFxyXG4gICAgICB9LFxyXG4gICAgICBwcmV2ZW50VXNlckV4aXN0ZW5jZUVycm9yczogdHJ1ZSxcclxuICAgICAgYWNjZXNzVG9rZW5WYWxpZGl0eTogY2RrLkR1cmF0aW9uLmhvdXJzKDEpLFxyXG4gICAgICBpZFRva2VuVmFsaWRpdHk6IGNkay5EdXJhdGlvbi5ob3VycygxKSxcclxuICAgICAgcmVmcmVzaFRva2VuVmFsaWRpdHk6IGNkay5EdXJhdGlvbi5kYXlzKDMwKSxcclxuICAgIH0pO1xyXG5cclxuICAgIC8vIOKUgOKUgOKUgCBBUEkgR2F0ZXdheSBSRVNUIEFQSSDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIBcclxuICAgIHRoaXMuYXBpID0gbmV3IGFwaWdhdGV3YXkuUmVzdEFwaSh0aGlzLCBcIlJvdXRlR3VhcmRBcGlcIiwge1xyXG4gICAgICByZXN0QXBpTmFtZTogXCJSb3V0ZUd1YXJkIEFQSVwiLFxyXG4gICAgICBkZXNjcmlwdGlvbjogXCJSb3V0ZUd1YXJkIFJFU1QgQVBJIGZvciBkaXNydXB0aW9uIGFsZXJ0cywgcm91dGUgbWFuYWdlbWVudCwgYW5kIFNPU1wiLFxyXG4gICAgICBkZXBsb3lPcHRpb25zOiB7XHJcbiAgICAgICAgc3RhZ2VOYW1lOiBcInYxXCIsXHJcbiAgICAgICAgdGhyb3R0bGluZ1JhdGVMaW1pdDogMTAwLFxyXG4gICAgICAgIHRocm90dGxpbmdCdXJzdExpbWl0OiAyMDAsXHJcbiAgICAgIH0sXHJcbiAgICAgIGRlZmF1bHRDb3JzUHJlZmxpZ2h0T3B0aW9uczoge1xyXG4gICAgICAgIGFsbG93T3JpZ2luczogYXBpZ2F0ZXdheS5Db3JzLkFMTF9PUklHSU5TLFxyXG4gICAgICAgIGFsbG93TWV0aG9kczogYXBpZ2F0ZXdheS5Db3JzLkFMTF9NRVRIT0RTLFxyXG4gICAgICAgIGFsbG93SGVhZGVyczogW1xyXG4gICAgICAgICAgXCJDb250ZW50LVR5cGVcIixcclxuICAgICAgICAgIFwiQXV0aG9yaXphdGlvblwiLFxyXG4gICAgICAgICAgXCJYLUFtei1EYXRlXCIsXHJcbiAgICAgICAgICBcIlgtQXBpLUtleVwiLFxyXG4gICAgICAgIF0sXHJcbiAgICAgIH0sXHJcbiAgICB9KTtcclxuXHJcbiAgICAvLyDilIDilIDilIAgQ29nbml0byBBdXRob3JpemVyIOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgFxyXG4gICAgdGhpcy5hdXRob3JpemVyID0gbmV3IGFwaWdhdGV3YXkuQ29nbml0b1VzZXJQb29sc0F1dGhvcml6ZXIoXHJcbiAgICAgIHRoaXMsXHJcbiAgICAgIFwiUm91dGVHdWFyZEF1dGhvcml6ZXJcIixcclxuICAgICAge1xyXG4gICAgICAgIGNvZ25pdG9Vc2VyUG9vbHM6IFt0aGlzLnVzZXJQb29sXSxcclxuICAgICAgICBhdXRob3JpemVyTmFtZTogXCJyb3V0ZWd1YXJkLWNvZ25pdG8tYXV0aG9yaXplclwiLFxyXG4gICAgICAgIGlkZW50aXR5U291cmNlOiBcIm1ldGhvZC5yZXF1ZXN0LmhlYWRlci5BdXRob3JpemF0aW9uXCIsXHJcbiAgICAgIH1cclxuICAgICk7XHJcblxyXG4gICAgLy8g4pSA4pSA4pSAIERlZmluZSBQcm90ZWN0ZWQgRW5kcG9pbnRzIOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgFxyXG4gICAgLy8gQ29tbW9uIG1ldGhvZCBvcHRpb25zIHJlcXVpcmluZyBDb2duaXRvIGF1dGhcclxuICAgIGNvbnN0IHByb3RlY3RlZE1ldGhvZE9wdGlvbnM6IGFwaWdhdGV3YXkuTWV0aG9kT3B0aW9ucyA9IHtcclxuICAgICAgYXV0aG9yaXphdGlvblR5cGU6IGFwaWdhdGV3YXkuQXV0aG9yaXphdGlvblR5cGUuQ09HTklUTyxcclxuICAgICAgYXV0aG9yaXplcjogdGhpcy5hdXRob3JpemVyLFxyXG4gICAgfTtcclxuXHJcbiAgICAvLyBNb2NrIGludGVncmF0aW9uIHBsYWNlaG9sZGVyIOKAlCBMYW1iZGEgaW50ZWdyYXRpb25zIHdpbGwgYmUgd2lyZWQgaW4gVGFzayAxMS4xXHJcbiAgICBjb25zdCBtb2NrSW50ZWdyYXRpb24gPSBuZXcgYXBpZ2F0ZXdheS5Nb2NrSW50ZWdyYXRpb24oe1xyXG4gICAgICBpbnRlZ3JhdGlvblJlc3BvbnNlczogW1xyXG4gICAgICAgIHtcclxuICAgICAgICAgIHN0YXR1c0NvZGU6IFwiMjAwXCIsXHJcbiAgICAgICAgICByZXNwb25zZVRlbXBsYXRlczoge1xyXG4gICAgICAgICAgICBcImFwcGxpY2F0aW9uL2pzb25cIjogSlNPTi5zdHJpbmdpZnkoeyBtZXNzYWdlOiBcIm5vdCB5ZXQgaW1wbGVtZW50ZWRcIiB9KSxcclxuICAgICAgICAgIH0sXHJcbiAgICAgICAgfSxcclxuICAgICAgXSxcclxuICAgICAgcmVxdWVzdFRlbXBsYXRlczoge1xyXG4gICAgICAgIFwiYXBwbGljYXRpb24vanNvblwiOiAne1wic3RhdHVzQ29kZVwiOiAyMDB9JyxcclxuICAgICAgfSxcclxuICAgIH0pO1xyXG5cclxuICAgIC8vIEhlYWx0aCBjaGVjayDigJQgdW5wcm90ZWN0ZWRcclxuICAgIGNvbnN0IGhlYWx0aFJlc291cmNlID0gdGhpcy5hcGkucm9vdC5hZGRSZXNvdXJjZShcImhlYWx0aFwiKTtcclxuICAgIGhlYWx0aFJlc291cmNlLmFkZE1ldGhvZChcIkdFVFwiLCBtb2NrSW50ZWdyYXRpb24sIHtcclxuICAgICAgYXV0aG9yaXphdGlvblR5cGU6IGFwaWdhdGV3YXkuQXV0aG9yaXphdGlvblR5cGUuTk9ORSxcclxuICAgIH0pO1xyXG5cclxuICAgIC8vIOKUgOKUgCBEaXNydXB0aW9ucyBlbmRwb2ludHMg4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSAXHJcbiAgICBjb25zdCBkaXNydXB0aW9ucyA9IHRoaXMuYXBpLnJvb3QuYWRkUmVzb3VyY2UoXCJkaXNydXB0aW9uc1wiKTtcclxuICAgIC8vIFBPU1QgL2Rpc3J1cHRpb25zXHJcbiAgICBkaXNydXB0aW9ucy5hZGRNZXRob2QoXCJQT1NUXCIsIG1vY2tJbnRlZ3JhdGlvbiwgcHJvdGVjdGVkTWV0aG9kT3B0aW9ucyk7XHJcbiAgICAvLyBHRVQgL2Rpc3J1cHRpb25zP3N0YXR1cz1hY3RpdmVcclxuICAgIGRpc3J1cHRpb25zLmFkZE1ldGhvZChcIkdFVFwiLCBtb2NrSW50ZWdyYXRpb24sIHByb3RlY3RlZE1ldGhvZE9wdGlvbnMpO1xyXG5cclxuICAgIC8vIFBVVCAvZGlzcnVwdGlvbnMve2Rpc3J1cHRpb25JZH0vcmVzb2x2ZVxyXG4gICAgY29uc3QgZGlzcnVwdGlvbkJ5SWQgPSBkaXNydXB0aW9ucy5hZGRSZXNvdXJjZShcIntkaXNydXB0aW9uSWR9XCIpO1xyXG4gICAgY29uc3QgcmVzb2x2ZVJlc291cmNlID0gZGlzcnVwdGlvbkJ5SWQuYWRkUmVzb3VyY2UoXCJyZXNvbHZlXCIpO1xyXG4gICAgcmVzb2x2ZVJlc291cmNlLmFkZE1ldGhvZChcIlBVVFwiLCBtb2NrSW50ZWdyYXRpb24sIHByb3RlY3RlZE1ldGhvZE9wdGlvbnMpO1xyXG5cclxuICAgIC8vIOKUgOKUgCBSb3V0ZXMgZW5kcG9pbnRzIOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgFxyXG4gICAgY29uc3Qgcm91dGVzID0gdGhpcy5hcGkucm9vdC5hZGRSZXNvdXJjZShcInJvdXRlc1wiKTtcclxuICAgIC8vIFBPU1QgL3JvdXRlc1xyXG4gICAgcm91dGVzLmFkZE1ldGhvZChcIlBPU1RcIiwgbW9ja0ludGVncmF0aW9uLCBwcm90ZWN0ZWRNZXRob2RPcHRpb25zKTtcclxuICAgIC8vIEdFVCAvcm91dGVzXHJcbiAgICByb3V0ZXMuYWRkTWV0aG9kKFwiR0VUXCIsIG1vY2tJbnRlZ3JhdGlvbiwgcHJvdGVjdGVkTWV0aG9kT3B0aW9ucyk7XHJcblxyXG4gICAgLy8gR0VUIC9yb3V0ZXMvc2VhcmNoXHJcbiAgICBjb25zdCByb3V0ZXNTZWFyY2ggPSByb3V0ZXMuYWRkUmVzb3VyY2UoXCJzZWFyY2hcIik7XHJcbiAgICByb3V0ZXNTZWFyY2guYWRkTWV0aG9kKFwiR0VUXCIsIG1vY2tJbnRlZ3JhdGlvbiwgcHJvdGVjdGVkTWV0aG9kT3B0aW9ucyk7XHJcblxyXG4gICAgLy8gREVMRVRFIC9yb3V0ZXMve3JvdXRlSWR9XHJcbiAgICBjb25zdCByb3V0ZUJ5SWQgPSByb3V0ZXMuYWRkUmVzb3VyY2UoXCJ7cm91dGVJZH1cIik7XHJcbiAgICByb3V0ZUJ5SWQuYWRkTWV0aG9kKFwiREVMRVRFXCIsIG1vY2tJbnRlZ3JhdGlvbiwgcHJvdGVjdGVkTWV0aG9kT3B0aW9ucyk7XHJcblxyXG4gICAgLy8gR0VUIC9yb3V0ZXMve3JvdXRlSWR9L3Jpc2stc2NvcmVzXHJcbiAgICBjb25zdCByaXNrU2NvcmVzID0gcm91dGVCeUlkLmFkZFJlc291cmNlKFwicmlzay1zY29yZXNcIik7XHJcbiAgICByaXNrU2NvcmVzLmFkZE1ldGhvZChcIkdFVFwiLCBtb2NrSW50ZWdyYXRpb24sIHByb3RlY3RlZE1ldGhvZE9wdGlvbnMpO1xyXG5cclxuICAgIC8vIOKUgOKUgCBTT1MgZW5kcG9pbnQg4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSAXHJcbiAgICBjb25zdCBzb3MgPSB0aGlzLmFwaS5yb290LmFkZFJlc291cmNlKFwic29zXCIpO1xyXG4gICAgLy8gUE9TVCAvc29zXHJcbiAgICBzb3MuYWRkTWV0aG9kKFwiUE9TVFwiLCBtb2NrSW50ZWdyYXRpb24sIHByb3RlY3RlZE1ldGhvZE9wdGlvbnMpO1xyXG5cclxuICAgIC8vIOKUgOKUgOKUgCBTdGFjayBPdXRwdXRzIOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgFxyXG4gICAgbmV3IGNkay5DZm5PdXRwdXQodGhpcywgXCJVc2VyUG9vbElkXCIsIHtcclxuICAgICAgdmFsdWU6IHRoaXMudXNlclBvb2wudXNlclBvb2xJZCxcclxuICAgICAgZGVzY3JpcHRpb246IFwiQ29nbml0byBVc2VyIFBvb2wgSURcIixcclxuICAgICAgZXhwb3J0TmFtZTogXCJSb3V0ZUd1YXJkLVVzZXJQb29sSWRcIixcclxuICAgIH0pO1xyXG5cclxuICAgIG5ldyBjZGsuQ2ZuT3V0cHV0KHRoaXMsIFwiVXNlclBvb2xDbGllbnRJZFwiLCB7XHJcbiAgICAgIHZhbHVlOiB0aGlzLnVzZXJQb29sQ2xpZW50LnVzZXJQb29sQ2xpZW50SWQsXHJcbiAgICAgIGRlc2NyaXB0aW9uOiBcIkNvZ25pdG8gVXNlciBQb29sIENsaWVudCBJRFwiLFxyXG4gICAgICBleHBvcnROYW1lOiBcIlJvdXRlR3VhcmQtVXNlclBvb2xDbGllbnRJZFwiLFxyXG4gICAgfSk7XHJcblxyXG4gICAgbmV3IGNkay5DZm5PdXRwdXQodGhpcywgXCJBcGlFbmRwb2ludFwiLCB7XHJcbiAgICAgIHZhbHVlOiB0aGlzLmFwaS51cmwsXHJcbiAgICAgIGRlc2NyaXB0aW9uOiBcIkFQSSBHYXRld2F5IGVuZHBvaW50IFVSTFwiLFxyXG4gICAgICBleHBvcnROYW1lOiBcIlJvdXRlR3VhcmQtQXBpRW5kcG9pbnRcIixcclxuICAgIH0pO1xyXG4gIH1cclxufVxyXG4iXX0=