from motor.motor_asyncio import AsyncIOMotorClient
import os
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

MONGODB_URI = os.getenv("MONGODB_URI")
if MONGODB_URI:
    safe_uri = MONGODB_URI.split("@")[-1]  # Hide credentials
    print(f"[DB] Connecting to Cloud DB: ...@{safe_uri}")
else:
    print("[DB] CRITICAL: MONGODB_URI not found in environment.")

client = AsyncIOMotorClient(MONGODB_URI) if MONGODB_URI else None
db = client.pathify if client is not None else None
