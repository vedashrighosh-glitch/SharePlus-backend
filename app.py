from flask import Flask, jsonify, request
from flask_sqlalchemy import SQLAlchemy
from dotenv import load_dotenv
import os
from flask_cors import CORS

load_dotenv()

app = Flask(__name__)
CORS(app)
app.config["SQLALCHEMY_DATABASE_URI"] = os.getenv("DATABASE_URL").replace("postgresql://", "postgresql+psycopg2://", 1)
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

db = SQLAlchemy(app)

@app.route("/")
def home():
    return jsonify({
        "message": "Welcome to SharePlus Backend!"
    })

@app.route("/api/health")
def health():
    return jsonify({
        "status": "working",
        "application": "SharePlus"
    })

@app.route("/api/test-db")
def test_db():
    try:
        with db.engine.connect() as connection:
            result = connection.execute(db.text("SELECT 1"))
            return jsonify({
                "status": "connected",
                "result": result.scalar()
            })
    except Exception as e:
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500

@app.route("/requirements", methods=["POST"])
def add_requirement():
    try:
        data = request.get_json()

        required = ["business_id", "title", "category",
                    "quantity", "unit", "budget"]

        for field in required:
            if data is None or data.get(field) is None:
                return jsonify({
                    "message": f"{field} is required"
                }), 400

        result = db.session.execute(
            db.text("""
                INSERT INTO requirements
                (business_id, title, category, description,
                 quantity, unit, budget, area)
                VALUES
                (:business_id, :title, :category, :description,
                 :quantity, :unit, :budget, :area)
                RETURNING *
            """),
            {
                "business_id": data["business_id"],
                "title": data["title"],
                "category": data["category"],
                "description": data.get("description"),
                "quantity": data["quantity"],
                "unit": data["unit"],
                "budget": data["budget"],
                "area": data.get("area")
            }
        )

        requirement = result.mappings().first()
        db.session.commit()

        return jsonify({
            "message": "Requirement added successfully!",
            "requirement": dict(requirement)
        }), 201

    except Exception as e:
        db.session.rollback()
        return jsonify({"message": str(e)}), 500

@app.route("/resources", methods=["GET"])
def get_resources():
    try:
        result = db.session.execute(
            db.text("SELECT * FROM resources ORDER BY id DESC")
        )

        resources = [dict(row) for row in result.mappings().all()]

        return jsonify({
            "resources": resources
        })

    except Exception as e:
        return jsonify({
            "message": "Failed to fetch resources",
            "error": str(e)
        }), 500
@app.route("/resources", methods=["POST"])
def add_resource():
    try:
        data = request.get_json()

        required = ["business_id", "title", "category",
                    "quantity", "unit", "price"]

        for field in required:
            if data is None or data.get(field) is None:
                return jsonify({
                    "message": f"{field} is required"
                }), 400

        result = db.session.execute(
            db.text("""
                INSERT INTO resources
                (business_id, title, category, description,
                 quantity, unit, price, area)
                VALUES
                (:business_id, :title, :category, :description,
                 :quantity, :unit, :price, :area)
                RETURNING *
            """),
            {
                "business_id": data["business_id"],
                "title": data["title"],
                "category": data["category"],
                "description": data.get("description"),
                "quantity": data["quantity"],
                "unit": data["unit"],
                "price": data["price"],
                "area": data.get("area")
            }
        )

        resource = result.mappings().first()
        db.session.commit()

        return jsonify({
            "message": "Resource added successfully!",
            "resource": dict(resource)
        }), 201

    except Exception as e:
        db.session.rollback()
        return jsonify({"message": str(e)}), 500

@app.route("/match/<int:requirement_id>", methods=["GET"])
def match_resources(requirement_id):
    try:
        requirement_result = db.session.execute(
            db.text("""
                SELECT * FROM requirements
                WHERE id = :requirement_id
            """),
            {"requirement_id": requirement_id}
        )

        requirement = requirement_result.mappings().first()

        if requirement is None:
            return jsonify({
                "message": "Requirement not found"
            }), 404

        requirement = dict(requirement)

        resources_result = db.session.execute(
            db.text("""
                SELECT *,
                (quantity * price) AS total_cost
                FROM resources
                WHERE LOWER(category) = LOWER(:category)
                AND LOWER(unit) = LOWER(:unit)
                AND (area = :area OR area IS NULL)
                AND quantity > 0
                ORDER BY price ASC
            """),
            {
                "category": requirement["category"],
                "unit": requirement["unit"],
                "area": requirement["area"]
            }
        )

        resources = resources_result.mappings().all()

        remaining_quantity = float(requirement["quantity"])
        total_cost = 0
        selected_resources = []

        for resource in resources:
            if remaining_quantity <= 0:
                break

            resource = dict(resource)

            available = float(resource["quantity"])
            price = float(resource["price"])

            quantity_taken = min(
                available,
                remaining_quantity
            )

            cost = quantity_taken * price

            selected_resources.append({
                "resource_id": resource["id"],
                "title": resource["title"],
                "supplier_business_id": resource["business_id"],
                "available_quantity": available,
                "quantity_taken": quantity_taken,
                "unit": resource["unit"],
                "price_per_unit": price,
                "total_cost": cost,
                "area": resource["area"]
            })

            remaining_quantity -= quantity_taken
            total_cost += cost

        budget = float(requirement["budget"])
        requested_quantity = float(requirement["quantity"])

        return jsonify({
            "requirement": requirement,
            "requested_quantity": requested_quantity,
            "supplied_quantity": requested_quantity - remaining_quantity,
            "remaining_quantity": remaining_quantity,
            "total_cost": total_cost,
            "budget": budget,
            "within_budget": total_cost <= budget,
            "fully_matched": (
                remaining_quantity == 0 and total_cost <= budget
            ),
            "matches": selected_resources
        })

    except Exception as e:
        db.session.rollback()
        return jsonify({
            "message": "Matching failed",
            "error": str(e)
        }), 500


if __name__ == "__main__":
    app.run(debug=True, port=5000)