import { StackProps } from "aws-cdk-lib";
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';

interface AdminStackProps extends StackProps {
    /**
     * The StackPrefix to be used to deploy resrouces
     */
    StackPrefix: string;

    /**
     * The StageName for the current Environment
     */
    StageName: string;

    /**
     * DynamoDB table for locations
     */
    locationsTable: dynamodb.Table;

    /**
     * S3 bucket for RAG documents
     */
    ragDocumentsBucket: s3.Bucket;

}

export default AdminStackProps