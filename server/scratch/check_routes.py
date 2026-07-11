import sys
import os

sys.path.insert(0, os.path.abspath(os.path.dirname(__file__) + "/.."))

from app import app

for route in app.routes:
    if hasattr(route, "dependant") and route.dependant:
        print(f"Path: {route.path}")
        print(f"Query params: {[q.name for q in route.dependant.query_params]}")
        print(f"Body params: {[b.name for b in route.dependant.body_params]}")
