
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

const PORT = process.env.PORT || 5001;

app.listen(PORT, () => {
    console.log(`SharePlus server running on port ${PORT}`);
});
