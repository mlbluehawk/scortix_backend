import json
import os
import boto3

dynamodb = boto3.resource('dynamodb')
table = dynamodb.Table(os.environ['CONNECTIONS_TABLE'])

def handler(event, context):
    connection_id = event['requestContext']['connectionId']
    
    try:
        table.delete_item(
            Key={
                'connectionId': connection_id
            }
        )
        return {'statusCode': 200, 'body': 'Disconnected'}
    except Exception as e:
        print(f"Error removing connection: {str(e)}")
        return {'statusCode': 500, 'body': 'Failed to disconnect'}