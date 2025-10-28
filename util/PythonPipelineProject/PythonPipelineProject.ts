import { BuildSpec, LinuxBuildImage, PipelineProject } from "aws-cdk-lib/aws-codebuild";
import { Construct } from "constructs";
import { PythonPipelineProjectProps } from "./PythonPipelineProjectProps";

export class PythonPipelineProject extends Construct {
    public PythonPipelineProject: PipelineProject;

    constructor(scope: Construct, id: string, props: PythonPipelineProjectProps) {
        super(scope, id);

        this.PythonPipelineProject = new PipelineProject(this, props.PythonProject, {
            buildSpec: BuildSpec.fromObject({
                version: "0.2",
                phases: {
                    install: {
                        "runtime-versions": {
                            python: "3.13"
                        },
                        commands: [
                            `cd src/handlers/${props.PythonProject}`,
                            "pip install -r requirements.txt -t .",
                            "ls -l"
                        ]
                    }
                },
                artifacts: {
                    files: [
                        "**/*"
                    ],
                    "base-directory": `src/handlers/${props.PythonProject}`
                }
            }),
            environment: {
                buildImage: LinuxBuildImage.AMAZON_LINUX_2023_5
            },
            encryptionKey: props.EncryptionKey,
            role: props.CodebuildRole
        });

    }
}