import { aws_iam, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Construct } from "constructs";
import { PipelineStackProps } from "./PipelineStackProps";
import { AccountPrincipal, PolicyDocument, PolicyStatement, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { Key } from "aws-cdk-lib/aws-kms";
import { Bucket, BucketEncryption } from "aws-cdk-lib/aws-s3";
import { BuildSpec, LinuxBuildImage, PipelineProject } from "aws-cdk-lib/aws-codebuild";
import { PythonPipelineProject } from "../../util/PythonPipelineProject/PythonPipelineProject";
import { Artifact, Pipeline } from "aws-cdk-lib/aws-codepipeline";
import { CloudFormationCreateUpdateStackAction, CodeBuildAction, CodeStarConnectionsSourceAction } from "aws-cdk-lib/aws-codepipeline-actions";

export class PipelineStack extends Stack {

    public EncryptionKey: Key;
 
    constructor(scope: Construct, id: string, props: PipelineStackProps) {
        super(scope, id, props);

        //#region Load Roles

        const deploymentRole = new Role(this, 'DeploymentRole', {
            roleName: 'ScortixDeploymentRole',
            assumedBy: new ServicePrincipal('cloudformation.amazonaws.com'),
            inlinePolicies: {
                'ConfigPolicy': new PolicyDocument({
                    statements: [
                        new PolicyStatement({
                            actions: ['iam:PassRole'],
                            resources: [`arn:aws:iam::${props.DevConfig.ACCOUNT_ID}:role/${props.StackPrefix}-CodePipelineRole`]
                        }),
                        new PolicyStatement({
                            actions: ['ssm:GetParameters'],
                            resources: [`arn:aws:ssm:*:${props.DevConfig.ACCOUNT_ID}:parameter/*`]
                        }),
                        new PolicyStatement({
                            actions: ['iam:*'],
                            resources: [`arn:aws:iam::${props.DevConfig.ACCOUNT_ID}:role/*`]
                        }),
                        new PolicyStatement({
                            actions: ['lambda:*'],
                            resources: [`arn:aws:lambda:*:${props.DevConfig.ACCOUNT_ID}:function:*`, `arn:aws:lambda:*:${props.DevConfig.ACCOUNT_ID}:event-source-mapping:*`]
                        }),
                        new PolicyStatement({
                            actions: ['codedeploy:*'],
                            resources: [`arn:aws:codedeploy:*:${props.DevConfig.ACCOUNT_ID}:application:*`, `arn:aws:codedeploy:*:${props.DevConfig.ACCOUNT_ID}:deploymentgroup:*`]
                        }),
                        new PolicyStatement({
                            actions: ['s3:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['events:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['kms:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['cloudformation:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['apigateway:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['SNS:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['SQS:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['dynamodb:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['kinesis:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['secretsmanager:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['scheduler:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['cloudwatch:*'],
                            resources: [`*`]
                        }),
                        new PolicyStatement({
                            actions: ['logs:*'],
                            resources: [`*`]
                        }),
                    ]
                }),
            }
        });

        const codePipelineRole = new Role(this, "CodePipelineRole", {
            roleName: "ScortixCodePipelineRole",
            assumedBy: new ServicePrincipal('codepipeline.amazonaws.com'),
            inlinePolicies: {
                'PipelinePolicy': new PolicyDocument({
                    statements: [
                        new PolicyStatement({
                            actions: ["cloudformation:*"],
                            resources: ['*']
                        }),
                        new PolicyStatement({
                            actions: ["s3:*"],
                            resources: ['*']
                        }),
                        new PolicyStatement({
                            actions: ["kms:*"],
                            resources: ['*']
                        }),
                        new PolicyStatement({
                            actions: ["iam:*"],
                            resources: ['*']
                        }),
                    ]
                })
            }
        });

        const codeBuildRole = new Role(this, "CodeBuildRole", {
            roleName: "ScortixCodeBuildRole",
            assumedBy: new ServicePrincipal('codebuild.amazonaws.com'),
            inlinePolicies: {
                'BuildPolicy': new PolicyDocument({
                    statements: [
                        new PolicyStatement({
                            actions: ["s3:*"],
                            resources: ['*']
                        }),
                        new PolicyStatement({
                            actions: ["kms:*"],
                            resources: ['*']
                        }),
                        new PolicyStatement({
                            actions: ["logs:*"],
                            resources: ['*']
                        }),
                    ]
                })
            }
        });
        
        //#endregion

        //#region Account Principals
        
        const devAccountPrincipal = new AccountPrincipal(props.DevConfig.ACCOUNT_ID);

        //#endregion

        //#region EncryptionKey

        this.EncryptionKey = new Key(this, "ScortixArtifactKey", {
            alias: "key/scortix-artifacts",
            enabled: true,
            enableKeyRotation: true
        });

        this.EncryptionKey.grantDecrypt(devAccountPrincipal);
        this.EncryptionKey.grantDecrypt(deploymentRole);
        this.EncryptionKey.grantDecrypt(codePipelineRole);
        
        //#endregion

        //#region Artifact Bucket

        const artifactsBucket = new Bucket(this, "ScortixArtifactsBucket", {
            removalPolicy: RemovalPolicy.DESTROY,
            encryption: BucketEncryption.KMS,
            encryptionKey: this.EncryptionKey,
            enforceSSL: true
        });

        artifactsBucket.grantRead(devAccountPrincipal);
        artifactsBucket.grantPut(devAccountPrincipal);
        
        //#endregion

        //#region CDK Build Projects

        const cdkBuild = new PipelineProject(this, "ScortixCDKBuild", {
            buildSpec: BuildSpec.fromObject({
                version: "0.2",
                phases: {
                    install: {
                        "runtime-versions": {
                            nodejs: 22
                        },
                        commands: [
                            "npm install"
                        ]
                    },
                    build: {
                        commands: [
                            "npm run cdk synth --no-version-reporting --debug"
                        ]
                    },
                },
                artifacts: {
                    files: [
                        "**/*"
                    ],
                    "base-directory": "cdk.out"
                }
            }),
            environment: {
                buildImage: LinuxBuildImage.AMAZON_LINUX_2023_5
            },
            encryptionKey: this.EncryptionKey
        })
        
        //#endregion

        //#region Lambda Pipeline Projects

        const webSocketLambdaBuild = new PythonPipelineProject(this, "WebSocketLambdaBuild", {
            EncryptionKey: this.EncryptionKey,
            CodebuildRole: codeBuildRole,
            PythonProject: "WebSocket"
        });
        
        //#endregion

        //#region Lambda Output Artifacts
        
        const sourceOutput = new Artifact();
        const cdkBuildOutput = new Artifact("CDKBuildOutput");

        const webSocketLambdaOutput = new Artifact("WebSocketLambdaOutput");

        //#endregion

        //#region Pipeline
        
        const pipeline = new Pipeline(this, "ScortixPipeline", {
            pipelineName: "Scortix-Backend",
            artifactBucket: artifactsBucket
        });

        //#endregion

        //#region Pipeline Source Stage

        pipeline.addStage({
            stageName: "Source",
            actions: [
                new CodeStarConnectionsSourceAction(
                    {
                        actionName: "Checkout",
                        output: sourceOutput,
                        branch: "main",
                        connectionArn: "arn:aws:codeconnections:us-east-1:402270144775:connection/e1df3c1b-1507-4222-b233-6123d8e46e6f",
                        triggerOnPush: true,
                        repo: "sortify_infrastructure",
                        owner: "mlbluehawk"
                    }
                )
            ]
        });
        
        //#endregion

        //#region Pipeline Build Stage

        pipeline.addStage({
            stageName: "Build",
            actions: [
                new CodeBuildAction({
                    actionName: "CDKBuild",
                    project: cdkBuild,
                    input: sourceOutput,
                    outputs: [cdkBuildOutput]
                }),
                new CodeBuildAction({
                    actionName: "WebSocketLambdaBuild",
                    project: webSocketLambdaBuild.PythonPipelineProject,
                    input: sourceOutput,
                    outputs: [webSocketLambdaOutput]
                })
            ]
        });
        
        //#endregion

        //#region Pipeline DEV Stage

        pipeline.addStage({
            stageName: "DEV_Stage",
            actions: [
                new CloudFormationCreateUpdateStackAction({
                    actionName: "DEV_BaseResources",
                    stackName: "DEV-Scortix-BaseResources",
                    adminPermissions: true,
                    templatePath: cdkBuildOutput.atPath("DevBaseResourceStack.template.json"),
                    parameterOverrides: {
                        ...props.DevBaseResourceStack.WebSocketHandlerCode.assign(webSocketLambdaOutput.s3Location)
                    },
                    runOrder: 1,
                    extraInputs: [
                        webSocketLambdaOutput
                    ]
                }),
                // new CloudFormationCreateUpdateStackAction({
                //     actionName: "DEV_AdminStack",
                //     stackName: "DEV_AdminStack",
                //     adminPermissions: true,
                //     templatePath: cdkBuildOutput.atPath("DevAdminStack.template.json"),
                //     parameterOverrides: {
                //     },
                //     runOrder: 2,
                //     extraInputs: [webSocketLambdaOutput]
                // })
            ]
        });
        
        //#endregion

        //#region Pipeline PROD Stage
        
        //#endregion

        //#region Outputs

        //#endregion
    }
}