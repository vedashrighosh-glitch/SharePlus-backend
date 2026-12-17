
const express = require("express");
const pool = require("./db");

const app = express();

app.use(express.json());

// Test backend
app.get("/", (req, res) => {
    res.send("SharePlus Backend is Running!");
});

// Test Neon database
app.get("/test-db", async (req, res) => {
    try {
        const result = await pool.query("SELECT NOW()");
        res.json({
            message: "Neon Database Connected!",
            time: result.rows[0].now
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: "Database connection failed"
        });
    }
});

// Register a business
app.post("/businesses", async (req, res) => {
    try {
        const {
            business_name,
            industry,
            city,
            area,
            owner_user_id
        } = req.body;

        const result = await pool.query(
            `INSERT INTO businesses
            (owner_user_id, business_name, industry, city, area)
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *`,
            [
                owner_user_id || null,
                business_name,
                industry || null,
                city || "Bengaluru",
                area || null
            ]
        );

        res.status(201).json({
            message: "Business registered successfully!",
            business: result.rows[0]
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: "Business registration failed"
        });
    }
});

// Add a new resource
app.post("/resources", async (req, res) => {
    try {
        const {
            business_id,
            title,
            category,
            description,
            quantity,
            unit,
            price,
            area
        } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({
                message: "Resource title is required"
            });
        }

        const result = await pool.query(
            `INSERT INTO resources
            (business_id, title, category, description,
             quantity, unit, price, area)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING *`,
            [
                business_id ?? null,
                title.trim(),
                category ?? null,
                description ?? null,
                quantity ?? null,
                unit ?? null,
                price ?? null,
                area ?? null
            ]
        );

        res.status(201).json({
            message: "Resource added successfully!",
            resource: result.rows[0]
        });

    } catch (error) {
        console.error("Resource creation error:", error);
        res.status(500).json({
            message: "Failed to add resource"
        });
    }
});

// Match resources from multiple suppliers
app.get("/match/:requirement_id", async (req, res) => {
    try {
        const { requirement_id } = req.params;

        const requirementResult = await pool.query(
            "SELECT * FROM requirements WHERE id = $1",
            [requirement_id]
        );

        if (requirementResult.rows.length === 0) {
            return res.status(404).json({
                message: "Requirement not found"
            });
        }

        const requirement = requirementResult.rows[0];

        const resourcesResult = await pool.query(
            `SELECT *,
             (quantity * price) AS total_cost
             FROM resources
             WHERE LOWER(category) = LOWER($1)
             AND LOWER(unit) = LOWER($2)
             AND (area = $3 OR area IS NULL)
             AND quantity > 0
             ORDER BY price ASC`,
            [
                requirement.category,
                requirement.unit,
                requirement.area
            ]
        );

        let remainingQuantity = Number(requirement.quantity);
        let totalCost = 0;
        const selectedResources = [];

        for (const resource of resourcesResult.rows) {
            if (remainingQuantity <= 0) break;

            const available = Number(resource.quantity);
            const price = Number(resource.price);

            const quantityTaken = Math.min(
                available,
                remainingQuantity
            );

            const cost = quantityTaken * price;

            selectedResources.push({
                resource_id: resource.id,
                title: resource.title,
                supplier_business_id: resource.business_id,
                available_quantity: available,
                quantity_taken: quantityTaken,
                unit: resource.unit,
                price_per_unit: price,
                total_cost: cost,
                area: resource.area
            });

            remainingQuantity -= quantityTaken;
            totalCost += cost;
        }

        const budget = Number(requirement.budget);

        res.json({
            requirement,
            requested_quantity: Number(requirement.quantity),
            supplied_quantity:
                Number(requirement.quantity) - remainingQuantity,
            remaining_quantity: remainingQuantity,
            total_cost: totalCost,
            budget,
            within_budget: totalCost <= budget,
            fully_matched:
                remainingQuantity === 0 && totalCost <= budget,
            matches: selectedResources
        });

    } catch (error) {
        console.error("Matching error:", error);
        res.status(500).json({
            message: "Matching failed"
        });
    }
});

const PORT = process.env.PORT || 5001;

app.listen(PORT, () => {
    console.log(`SharePlus server running on port ${PORT}`);
});