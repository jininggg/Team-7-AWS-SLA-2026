#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { AuthStack } from "./stacks/auth-stack";

const app = new cdk.App();

new AuthStack(app, "RouteGuard-Auth", {
  env: {
    region: process.env.CDK_DEFAULT_REGION ?? "ap-southeast-1",
    account: process.env.CDK_DEFAULT_ACCOUNT,
  },
  description: "RouteGuard authentication (Cognito) and API Gateway with authorizer",
});

app.synth();
