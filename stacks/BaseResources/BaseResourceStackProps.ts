import { StackProps } from "aws-cdk-lib";

interface BaseResourceStackProps extends StackProps {
  	/**
	 * The StackPrefix to be used to deploy resrouces
	 */
	StackPrefix: string;

    /**
     * The StageName for the current Environment
     */
    StageName: string;

    /**
     * The domain name for custom domain
     */
    DomainName: string;

}

export default BaseResourceStackProps