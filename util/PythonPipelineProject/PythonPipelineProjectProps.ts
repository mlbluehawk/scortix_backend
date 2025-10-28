import { Role } from "aws-cdk-lib/aws-iam";
import { Key } from "aws-cdk-lib/aws-kms";

export interface PythonPipelineProjectProps {
    PythonProject: string,
    EncryptionKey: Key,
    CodebuildRole: Role
}