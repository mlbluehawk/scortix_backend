import json
import os
import boto3
import base64
from botocore.exceptions import ClientError

dynamodb = boto3.resource('dynamodb')
bedrock = boto3.client('bedrock-runtime')
s3_client = boto3.client('s3')
connections_table = dynamodb.Table(os.environ['CONNECTIONS_TABLE'])
locations_table = dynamodb.Table(os.environ['LOCATIONS_TABLE'])
bucket = os.environ['FILES_BUCKET']

def get_api_gateway_management(event):
    endpoint = f"https://{event['requestContext']['domainName']}/{event['requestContext']['stage']}"
    return boto3.client('apigatewaymanagementapi', endpoint_url=endpoint)

def send_to_client(api_client, connection_id, message):
    try:
        api_client.post_to_connection(
            ConnectionId=connection_id,
            Data=json.dumps(message).encode('utf-8')
        )
    except ClientError as e:
        if e.response.get('ResponseMetadata', {}).get('HTTPStatusCode') == 410:
            print(f"Connection {connection_id} no longer exists")
            connections_table.delete_item(Key={'connectionId': connection_id})
        else:
            print(f"Error sending message to client: {str(e)}")
            raise e

def handler(event, context):
    connection_id = event['requestContext']['connectionId']
    api_client = get_api_gateway_management(event)
    
    try:
        body = json.loads(event['body'])
        action = body.get('action', 'process_image')
        location_id = body.get('location')
        
        # Get location-specific guidelines using RAG
        location_context = ""
        if location_id:
            try:
                # Use Bedrock Knowledge Base for RAG retrieval
                bedrock_agent = boto3.client('bedrock-agent-runtime')
                
                rag_response = bedrock_agent.retrieve(
                    knowledgeBaseId=os.environ.get('KNOWLEDGE_BASE_ID', 'your-kb-id'),
                    retrievalQuery={
                        'text': f'recycling garbage waste guidelines rules {location_id}'
                    },
                    retrievalConfiguration={
                        'vectorSearchConfiguration': {
                            'numberOfResults': 5
                        }
                    }
                )
                
                # Extract relevant content from RAG results
                retrieved_docs = []
                for result in rag_response.get('retrievalResults', []):
                    content = result.get('content', {}).get('text', '')
                    if content:
                        retrieved_docs.append(content)
                
                if retrieved_docs:
                    location_context = "\n\n".join(retrieved_docs[:3])  # Use top 3 results
                    
            except Exception as e:
                print(f"Error with RAG retrieval: {str(e)}")
                # Fallback to basic location lookup
                try:
                    location_response = locations_table.get_item(
                        Key={'locationId': location_id}
                    )
                    if 'Item' in location_response:
                        location_context = location_response['Item'].get('guidelines', '')
                except Exception as fallback_e:
                    print(f"Fallback error: {str(fallback_e)}")
        
        # Handle presigned URL generation
        if action == 'generate_presigned_url':
            filename = body.get('filename')
            if not filename:
                send_to_client(api_client, connection_id, {
                    'error': 'No filename provided'
                })
                return {'statusCode': 400}
            
            try:
                content_type = body.get('content_type', 'image/png')
                presigned_url = s3_client.generate_presigned_url(
                    'put_object',
                    Params={
                        'Bucket': bucket, 
                        'Key': filename,
                        'ContentType': content_type
                    },
                    ExpiresIn=120
                )
                
                send_to_client(api_client, connection_id, {
                    'status': 'success',
                    'presigned_url': presigned_url,
                    'filename': filename,
                    'expires_in': 30
                })
                
                return {'statusCode': 200}
            except Exception as e:
                send_to_client(api_client, connection_id, {
                    'error': f'Failed to generate presigned URL: {str(e)}'
                })
                return {'statusCode': 500}
        
        # Original image processing logic
        # user_message = body.get('message')
        s3_key = body.get('s3_key')

        if not s3_key:
            send_to_client(api_client, connection_id, {
                'error': 'No S3 Key Provided'
            })
            return {'statusCode': 400}
        
        # Send acknowledgment to client
        send_to_client(api_client, connection_id, {
            'status': 'processing',
            'message': 'Processing your request...'
        })
        
        # Handle image from S3 if provided
        # s3_bucket = body.get('s3_bucket')
        
        if bucket and s3_key:
            # Get image from S3
            s3_response = s3_client.get_object(Bucket=bucket, Key=s3_key)
            image_data = s3_response['Body'].read()
            image_base64 = base64.b64encode(image_data).decode('utf-8')
            
            # Call Nova Premier with image
            request_body = {
                "messages": [{
                    "role": "user",
                    "content": [
                        {"text": f"""Task: Classify waste item as "garbage" or "recycling" based on location-specific guidelines.

Location-specific guidelines:
{location_context}

Instructions:
1. Use the above guidelines to classify the image
2. Provide response in format:
   <ItemDescription>Brief description</ItemDescription>
   <Classification>garbage or recycling</Classification>
   <Explanation>Brief explanation based on local guidelines</Explanation>

If no location guidelines available, use general rules:
""" if location_context else """
                        Task: Classify a given waste item image as either "garbage" or "recycling" based on information from two provided webpages.

                        Instructions:
                            1. Carefully review the information provided on the following two webpages:
                            <Webpage_1>
                            Recycling - https://sanjoserecycles.org/what-to-do/curbside/
                            </Webpage_1>
                            <Webpage_2>
                            Garbage - https://sanjoserecycles.org/what-to-do/garbage/
                            </Webpage_2>

                            2. Analyze the image of the waste item enclosed in <Image> tags.
                            3. Refer to the guidelines and examples on the webpages to determine whether the item should be classified as "garbage" or "recycling".
                            4. Provide your response 


                            in the following format:

                            <Response_format>
                            Item description: A brief description of the item in the image enclosed in <ItemDescription> tags
                            Classification: A single word classification, either "garbage" or "recycling", enclosed in <Classification> tags
                            Explanation: A brief explanation for your classification enclosed in <Explanation> tags
                            </Response_format>

                            Image to be classified:
                            <Image>
                            [Image of the waste item will be provided here]
                            </Image>


                        """},
                        {
                            "image": {
                                "format": "png",
                                "source": {"bytes": image_base64}
                            }
                        }
                    ]
                }],
                "inferenceConfig": {
                    "max_new_tokens": 512,
                    "temperature": 0.7,
                    "top_p": 0.9
                }
            }
            
            response = bedrock.invoke_model(
                modelId='amazon.nova-lite-v1:0',
                body=json.dumps(request_body),
                contentType='application/json'
            )
            
            response_body = json.loads(response['body'].read())
            bedrock_response = response_body['output']['message']['content'][0]['text']
        else:
            # Text-only request
            request_body = {
                "messages": [{
                    "role": "user",
                    "content": [{"text": user_message}]
                }],
                "inferenceConfig": {
                    "max_new_tokens": 512,
                    "temperature": 0.7,
                    "top_p": 0.9
                }
            }
            
            response = bedrock.invoke_model(
                modelId='amazon.nova-premier-v1:0',
                body=json.dumps(request_body),
                contentType='application/json'
            )
            
            response_body = json.loads(response['body'].read())
            bedrock_response = response_body['output']['message']['content'][0]['text']
        
        # Send the Bedrock response back to the client
        send_to_client(api_client, connection_id, {
            'status': 'complete',
            'response': bedrock_response
        })
        
        return {'statusCode': 200}
    
    except Exception as e:
        print(f"Error processing message: {str(e)}")
        
        try:
            send_to_client(api_client, connection_id, {
                'status': 'error',
                'message': 'An error occurred while processing your request'
            })
        except Exception as send_err:
            print(f"Error sending error message to client: {str(send_err)}")
        
        return {'statusCode': 500}