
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

// Get all registered businesses
app.get("/businesses", async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT * FROM businesses"
        );

        res.json(result.rows);

    } catch (error) {
        console.error("Fetch Businesses Error:", error);

        res.status(500).json({
            message: "Failed to fetch businesses"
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

// GET all resources
app.get("/resources", async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                resources.*,
                businesses.business_name,
                businesses.city
            FROM resources
            JOIN businesses
            ON resources.business_id = businesses.id
            ORDER BY resources.id DESC
        `);

        res.json(result.rows);

    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: "Failed to retrieve resources"
        });
    }
});


// GET a single resource by ID
app.get("/resources/:id", async (req, res) => {
    try {
        const { id } = req.params;

        const result = await pool.query(
            "SELECT * FROM resources WHERE id = $1",
            [id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "Resource not found"
            });
        }

        res.json(result.rows[0]);

    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: "Failed to retrieve resource"
        });
    }
});


// POST a new resource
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

        if (!business_id || !title || !category) {
            return res.status(400).json({
                message: "Business ID, title and category are required"
            });
        }

        const result = await pool.query(
            `INSERT INTO resources
            (business_id, title, category, description,
             quantity, unit, price, area)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING *`,
            [
                business_id,
                title,
                category,
                description || null,
                quantity ?? null,
                unit || null,
                price ?? null,
                area || null
            ]
        );

        res.status(201).json({
            message: "Resource added successfully!",
            resource: result.rows[0]
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: "Failed to add resource"
        });
    }
});

// GET all requirements
app.get("/requirements", async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                requirements.*,
                businesses.business_name,
                businesses.city
            FROM requirements
            JOIN businesses
            ON requirements.business_id = businesses.id
            ORDER BY requirements.id DESC
        `);

        res.json(result.rows);

    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: "Failed to retrieve requirements"
        });
    }
});


// POST a new requirement
app.post("/requirements", async (req, res) => {
    try {
        const {
            business_id,
            title,
            category,
            description,
            quantity,
            unit,
            budget,
            area
        } = req.body;

        if (!business_id || !title || !category) {
            return res.status(400).json({
                message: "Business ID, title and category are required"
            });
        }

        const result = await pool.query(
            `INSERT INTO requirements
            (business_id, title, category, description,
             quantity, unit, budget, area)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING *`,
            [
                business_id,
                title,
                category,
                description || null,
                quantity ?? null,
                unit || null,
                budget ?? null,
                area || null
            ]
        );

        res.status(201).json({
            message: "Requirement added successfully!",
            requirement: result.rows[0]
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: "Failed to add requirement"
        });
    }
});


app.get("/matches/:requirementId", async (req, res) => {
    try {
        const { requirementId } = req.params;

        // Get requirement and buyer business location
        const requirementResult = await pool.query(
            `SELECT
                r.*,
                b.latitude AS buyer_latitude,
                b.longitude AS buyer_longitude
             FROM requirements r
             JOIN businesses b ON r.business_id = b.id
             WHERE r.id = $1`,
            [requirementId]
        );

        if (requirementResult.rows.length === 0) {
            return res.status(404).json({
                message: "Requirement not found"
            });
        }

        const requirement = requirementResult.rows[0];

        // Check whether buyer coordinates are available
        if (
            requirement.buyer_latitude == null ||
            requirement.buyer_longitude == null
        ) {
            return res.status(400).json({
                message: "Buyer location coordinates are missing"
            });
        }

        // Find matching resources within budget and rank by distance
        const matchResult = await pool.query(
            `SELECT
                r.id AS resource_id,
                r.title AS resource_title,
                r.category,
                r.quantity AS available_quantity,
                r.unit,
                r.price,
                r.area,
                b.id AS supplier_business_id,
                b.business_name AS supplier_business,
                b.city,

                CASE
                    WHEN b.latitude IS NOT NULL
                     AND b.longitude IS NOT NULL
                    THEN ROUND((
                        6371 * ACOS(
                            LEAST(1, GREATEST(-1,
                                COS(RADIANS($1)) *
                                COS(RADIANS(b.latitude)) *
                                COS(RADIANS(b.longitude) - RADIANS($2)) +
                                SIN(RADIANS($1)) *
                                SIN(RADIANS(b.latitude))
                            ))
                        )
                    )::numeric, 2)
                    ELSE NULL
                END AS distance_km

            FROM resources r
            JOIN businesses b ON r.business_id = b.id

            WHERE LOWER(TRIM(r.category)) = LOWER(TRIM($3))
              AND LOWER(TRIM(r.unit)) = LOWER(TRIM($4))
              AND r.quantity >= $5
              AND r.business_id <> $6
              AND r.price IS NOT NULL
              AND r.price <= $7

            ORDER BY distance_km ASC NULLS LAST, r.price ASC`,

            [
                requirement.buyer_latitude,
                requirement.buyer_longitude,
                requirement.category,
                requirement.unit,
                requirement.quantity,
                requirement.business_id,
                requirement.budget
            ]
        );

        res.json({
            message: "Matching resources found successfully!",
            requirement: requirement,
            matching_criteria: {
                category: requirement.category,
                unit: requirement.unit,
                minimum_quantity: requirement.quantity,
                maximum_price_per_unit: requirement.budget,
                ranking: "Nearest suppliers first"
            },
            total_matches: matchResult.rows.length,
            matches: matchResult.rows
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: "Matching failed",
            error: error.message
        });
    }
});


const PORT = process.env.PORT || 5001;

app.listen(PORT, () => {
    console.log(`SharePlus server running on port ${PORT}`);
});
