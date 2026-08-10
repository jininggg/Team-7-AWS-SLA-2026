#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { AuthStack } from "./stacks/auth-stack";
import { DataStack } from "./stacks/data-stack";

const app = new cdk.App();

const env = {
  region: process.env.CDK_DEFAULT_REGION ?? "ap-southeast-1",
  account: process.env.CDK_DEFAULT_ACCOUNT,
};

new AuthStack(app, "RouteGuard-Auth", {
  env,
  description: "RouteGuard authentication (Cognito) and API Gateway with authorizer",
});

new DataStack(app, "RouteGuard-Data", {
  env,
  description: "RouteGuard DynamoDB tables (Disruptions, User Profiles, Risk Scores, Alert Dedup)",
});

app.synth();
