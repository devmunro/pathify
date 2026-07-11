import sys
import os

sys.path.insert(0, os.path.abspath(os.path.dirname(__file__) + "/.."))

from app import app
from starlette.routing import Match

scope = {
    "type": "http",
    "method": "GET",
    "path": "/hike/hikes",
    "headers": [],
}

for route in app.routes:
    match, child_scope = route.matches(scope)
    print(f"Route: {getattr(route, 'path', route)} | Method: {getattr(route, 'methods', [])} | Match: {match}")
