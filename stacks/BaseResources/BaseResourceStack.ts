import { Construct } from 'constructs';
import BaseResourceStackProps from './BaseResourceStackProps';
import { Stack, Duration, RemovalPolicy, CfnParameter } from 'aws-cdk-lib';
import * as apigatewayv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as apigatewayv2_integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as certificatemanager from 'aws-cdk-lib/aws-certificatemanager';
import * as route53targets from 'aws-cdk-lib/aws-route53-targets';

export class BaseResourceStack extends Stack {
  public WebSocketHandlerCode: lambda.CfnParametersCode;
  constructor(scope: Construct, id: string, props: BaseResourceStackProps) {
    super(scope, id, props);

    this.WebSocketHandlerCode = lambda.Code.fromCfnParameters({
      bucketNameParam: new CfnParameter(this, "WSHB"),
      objectKeyParam: new CfnParameter(this, "WSHO")
    })

    // Create S3 bucket for file uploads
    const uploadBucket = new s3.Bucket(this, 'SortifyUploadBucket', {
      // bucketName: 'sortifytestbucket',
      removalPolicy: RemovalPolicy.DESTROY,
      cors: [{
        allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.POST],
        allowedOrigins: ['*'],
        allowedHeaders: ['*'],
      }],
    });

    // Create a DynamoDB table to store WebSocket connection IDs
    const connectionsTable = new dynamodb.Table(this, 'WebSocketConnections', {
      partitionKey: {
        name: 'connectionId',
        type: dynamodb.AttributeType.STRING,
      },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.DESTROY, // For development; use RETAIN for production
    });

    // Create Lambda functions for WebSocket API
    const connectHandler = new lambda.Function(this, 'WebSocketConnectHandler', {
      runtime: lambda.Runtime.PYTHON_3_13,
      handler: 'connect.handler',
      code: this.WebSocketHandlerCode,
      environment: {
        CONNECTIONS_TABLE: connectionsTable.tableName,
      },
    });

    const disconnectHandler = new lambda.Function(this, 'WebSocketDisconnectHandler', {
      runtime: lambda.Runtime.PYTHON_3_13,
      handler: 'disconnect.handler',
      code: this.WebSocketHandlerCode,
      environment: {
        CONNECTIONS_TABLE: connectionsTable.tableName,
      },
    });

    const messageHandler = new lambda.Function(this, 'WebSocketMessageHandler', {
      runtime: lambda.Runtime.PYTHON_3_13,
      handler: 'message.handler',
      code: this.WebSocketHandlerCode,
      timeout: Duration.seconds(30),
      environment: {
        CONNECTIONS_TABLE: connectionsTable.tableName,
        FILES_BUCKET: uploadBucket.bucketName
      },
    });

    // Grant permissions
    connectionsTable.grantReadWriteData(connectHandler);
    connectionsTable.grantReadWriteData(disconnectHandler);
    connectionsTable.grantReadWriteData(messageHandler);

    // Grant Bedrock permissions to the message handler
    messageHandler.addToRolePolicy(new iam.PolicyStatement({
      actions: [
        'bedrock:InvokeModel',
        'bedrock:InvokeModelWithResponseStream'
      ],
      resources: ['*'],
    }));

    // Grant S3 permissions to the message handler
    uploadBucket.grantReadWrite(messageHandler);

    // Create WebSocket API
    const webSocketApi = new apigatewayv2.WebSocketApi(this, 'BedrockWebSocketApi', {
      connectRouteOptions: {
        integration: new apigatewayv2_integrations.WebSocketLambdaIntegration(
          'ConnectIntegration',
          connectHandler
        ),
      },
      disconnectRouteOptions: {
        integration: new apigatewayv2_integrations.WebSocketLambdaIntegration(
          'DisconnectIntegration',
          disconnectHandler
        ),
      },
    });

    // Add route for handling messages
    webSocketApi.addRoute('message', {
      integration: new apigatewayv2_integrations.WebSocketLambdaIntegration(
        'MessageIntegration',
        messageHandler
      ),
    });

    // Add default route to handle all other messages
    webSocketApi.addRoute('$default', {
      integration: new apigatewayv2_integrations.WebSocketLambdaIntegration(
        'DefaultIntegration',
        messageHandler
      ),
    });

    // Get hosted zone
    const hostedZone = route53.HostedZone.fromLookup(this, 'HostedZone', {
      domainName: props.DomainName,
    });

    // Create certificate
    const certificate = new certificatemanager.Certificate(this, 'WebSocketCertificate', {
      domainName: `ws.${props.DomainName}`,
      validation: certificatemanager.CertificateValidation.fromDns(hostedZone),
    });

    // Create custom domain
    const domainName = new apigatewayv2.DomainName(this, 'WebSocketDomain', {
      domainName: props.DomainName == "PROD" ? `ws.${props.DomainName}` : `ws.${props.StageName}.${props.DomainName}`,
      certificate,
    });

    // Deploy the API
    const stage = new apigatewayv2.WebSocketStage(this, 'WebSocketStage', {
      webSocketApi,
      stageName: props.StageName,
      autoDeploy: true,
      domainMapping: {
        domainName,
      },
    });

    // Create Route53 record
    new route53.ARecord(this, 'WebSocketAliasRecord', {
      zone: hostedZone,
      recordName: props.DomainName == "PROD" ? 'ws' : `ws.${props.StageName}`,
      target: route53.RecordTarget.fromAlias(
        new route53targets.ApiGatewayv2DomainProperties(
          domainName.regionalDomainName,
          domainName.regionalHostedZoneId
        )
      ),
    });

    // Grant permissions for the Lambda functions to manage WebSocket connections
    const apiGatewayPolicy = new iam.PolicyStatement({
      actions: ['execute-api:ManageConnections'],
      resources: [
        `arn:aws:execute-api:${this.region}:${this.account}:${webSocketApi.apiId}/${stage.stageName}/*`
      ],
    });
    
    messageHandler.addToRolePolicy(apiGatewayPolicy);
  }
}