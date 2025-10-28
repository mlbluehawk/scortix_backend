import { StackProps } from "aws-cdk-lib";
import { CDKEnvContext } from "../../util/Interfaces/CDKEnvContext";
import { BaseResourceStack } from "../BaseResources/BaseResourceStack";

export interface PipelineStackProps extends StackProps {
    StackPrefix: string;

    DevConfig: CDKEnvContext;
    // ProdConfig: CDKEnvContext;

    DevBaseResourceStack: BaseResourceStack;
    // ProdBaseResourceStack: BaseResourceStack;

    // DevAdminStack: StackProps;
    // ProdAdminStack: StackProps; 
}