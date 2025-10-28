#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { BaseResourceStack } from '../stacks/BaseResources/BaseResourceStack';
import { AdminStack } from '../stacks/AdminStack/AdminStack';
import { RegionInfo } from 'aws-cdk-lib/region-info';
import { CDKEnvContext } from '../util/Interfaces/CDKEnvContext';
import { PipelineStack } from '../stacks/PipelineStack/PipelineStack';

const app = new cdk.App();

const devConfig: CDKEnvContext = app.node.tryGetContext("environments")["DEV"];
const domainName: string = app.node.tryGetContext("domainName");

const devBaseResourceStack = new BaseResourceStack(app, 'DevBaseResourceStack', {
  StackPrefix: 'Scortix',
  StageName: 'DEV',
  DomainName: domainName,
  env: {
    account: devConfig.ACCOUNT_ID,
    region: devConfig.REGION
  }
});

new PipelineStack(app, "ScortixPipelineStack", {
  StackPrefix: "Scortix",
  env: {
    account: devConfig.ACCOUNT_ID,
    region: devConfig.REGION
  },
  DevBaseResourceStack: devBaseResourceStack,
  DevConfig: devConfig
})