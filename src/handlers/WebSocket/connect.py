import json
import os
import boto3
from datetime import datetime

dynamodb = boto3.resource('dynamodb')
table = dynamodb.Table(os.environ['CONNECTIONS_TABLE'])

def handler(event, context):
    connection_id = event['requestContext']['connectionId']
    
    try:
        table.put_item(
            Item={
                'connectionId': connection_id,
                'timestamp': datetime.now().isoformat()
            }
        )
        return {'statusCode': 200, 'body': 'Connected'}
    except Exception as e:
        print(f"Error storing connection: {str(e)}")
        return {'statusCode': 500, 'body': 'Failed to connect'}