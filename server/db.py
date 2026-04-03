from motor.motor_asyncio import AsyncIOMotorClient
import os
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

MONGODB_URI = os.getenv("MONGODB_URI")

# Debug: Print connection status (safe)
if MONGODB_URI:
    safe_uri = MONGODB_URI.split("@")[-1]  # Hide credentials
    print(f"[DB] Connecting to Cloud DB: ...@{safe_uri}")
else:
    print("[DB] WARNING: MONGODB_URI not found in environment! Falling back to localhost.")

if not MONGODB_URI:
    # Attempt to load from parent directory as fallback
    load_dotenv("../.env")
    MONGODB_URI = os.getenv("MONGODB_URI")

client = AsyncIOMotorClient(MONGODB_URI) if MONGODB_URI else AsyncIOMotorClient("mongodb://localhost:27017")
db = client.pathify
