import { Construct } from 'constructs';
import { Stack, Duration, RemovalPolicy } from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import AdminStackProps from './AdminStackProps';

export class AdminStack extends Stack {
  constructor(scope: Construct, id: string, props: AdminStackProps) {
    super(scope, id, props);

    // Cognito User Pool
    const userPool = new cognito.UserPool(this, 'AdminUserPool', {
      userPoolName: 'sortify-admin-pool',
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
      },
      removalPolicy: RemovalPolicy.DESTROY,
    });

    // Cognito User Pool Client
    const userPoolClient = new cognito.UserPoolClient(this, 'AdminUserPoolClient', {
      userPool,
      generateSecret: false,
      authFlows: {
        userPassword: true,
        userSrp: true,
      },
    });

    // Admin Lambda Function
    const adminHandler = new lambda.Function(this, 'AdminHandler', {
      runtime: lambda.Runtime.PYTHON_3_13,
      handler: 'admin.handler',
      code: lambda.Code.fromAsset('lambda/admin'),
      timeout: Duration.seconds(30),
      environment: {
        LOCATIONS_TABLE: props.locationsTable.tableName,
        RAG_DOCUMENTS_BUCKET: props.ragDocumentsBucket.bucketName,
      },
    });

    // Grant permissions
    props.locationsTable.grantReadWriteData(adminHandler);
    props.ragDocumentsBucket.grantReadWrite(adminHandler);

    // Cognito Authorizer
    const authorizer = new apigateway.CognitoUserPoolsAuthorizer(this, 'AdminAuthorizer', {
      cognitoUserPools: [userPool],
    });

    // REST API
    const api = new apigateway.RestApi(this, 'AdminApi', {
      restApiName: 'Sortify Admin API',
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ['Content-Type', 'Authorization'],
      },
    });

    const adminIntegration = new apigateway.LambdaIntegration(adminHandler);

    // API Routes
    const locationsResource = api.root.addResource('locations');
    locationsResource.addMethod('GET', adminIntegration, {
      authorizer,
      authorizationType: apigateway.AuthorizationType.COGNITO,
    });
    locationsResource.addMethod('POST', adminIntegration, {
      authorizer,
      authorizationType: apigateway.AuthorizationType.COGNITO,
    });

    const locationResource = locationsResource.addResource('{locationId}');
    locationResource.addMethod('GET', adminIntegration, {
      authorizer,
      authorizationType: apigateway.AuthorizationType.COGNITO,
    });
    locationResource.addMethod('PUT', adminIntegration, {
      authorizer,
      authorizationType: apigateway.AuthorizationType.COGNITO,
    });
    locationResource.addMethod('DELETE', adminIntegration, {
      authorizer,
      authorizationType: apigateway.AuthorizationType.COGNITO,
    });

    // Bulk operations
    const bulkResource = api.root.addResource('bulk');
    bulkResource.addResource('import').addMethod('POST', adminIntegration, {
      authorizer,
      authorizationType: apigateway.AuthorizationType.COGNITO,
    });

    // S3 bucket for admin web interface
    const adminWebBucket = new s3.Bucket(this, 'AdminWebBucket', {
      websiteIndexDocument: 'index.html',
      publicReadAccess: true,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    // CloudFront distribution
    const distribution = new cloudfront.Distribution(this, 'AdminDistribution', {
      defaultBehavior: {
        origin: new origins.S3Origin(adminWebBucket),
      },
    });

    // Output values
    this.exportValue(userPool.userPoolId, { name: 'AdminUserPoolId' });
    this.exportValue(userPoolClient.userPoolClientId, { name: 'AdminUserPoolClientId' });
    this.exportValue(api.restApiId, { name: 'AdminApiId' });
    this.exportValue(distribution.distributionDomainName, { name: 'AdminWebUrl' });
  }
}