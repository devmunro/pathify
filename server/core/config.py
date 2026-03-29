import os
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

# MongoDB
MONGODB_URI = os.getenv("MONGODB_URI")
if not MONGODB_URI:
    print("❌ CRITICAL: MONGODB_URI is missing from environment variables!")

# Google OAuth
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID")
if not GOOGLE_CLIENT_ID:
    print("⚠️ WARNING: GOOGLE_CLIENT_ID is missing from environment variables!")

# JWT
JWT_SECRET = os.getenv("JWT_SECRET")
if not JWT_SECRET:
    print("❌ CRITICAL: JWT_SECRET is missing from environment variables! Auth will fail.")

JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
