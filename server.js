
const express = require("express");
const pool = require("./db");
const bcrypt = require("bcryptjs");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const cors = require("cors");
require("dotenv").config();

const app = express();

app.use(express.json());
// Allow frontend requests with login sessions
app.use(cors({
    origin: true,
    credentials: true
}));

// Store login sessions in PostgreSQL
app.use(session({
    store: new PgSession({
        pool: pool,
        tableName: "user_sessions",
        createTableIfMissing: true
    }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 24 * 60 * 60 * 1000
    }
}));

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


// MEMBER 1: User Registration
app.post("/api/auth/register", async (req, res) => {
    try {
        const { full_name, username, email, phone, password } = req.body;

        if (!full_name || !username || !email || !password) {
            return res.status(400).json({
                message: "Name, username, email and password are required."
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                message: "Password must be at least 8 characters."
            });
        }

        const password_hash = await bcrypt.hash(password, 12);

        const result = await pool.query(
            `INSERT INTO users
             (full_name, username, email, phone, password_hash)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, full_name, username, email, phone`,
            [full_name.trim(), username.trim(), email.trim().toLowerCase(),
             phone || null, password_hash]
        );

        req.session.user = result.rows[0];

        res.status(201).json({
            message: "Registration successful!",
            user: result.rows[0]
        });

    } catch (error) {
        if (error.code === "23505") {
            return res.status(409).json({
                message: "Username or email already exists."
            });
        }

        console.error("Registration error:", error.message);
        res.status(500).json({
            message: "Registration failed."
        });
    }
});


// MEMBER 1: User Login
app.post("/api/auth/login", async (req, res) => {
    try {
        const { identifier, password } = req.body;

        if (!identifier || !password) {
            return res.status(400).json({
                message: "Username/email and password are required."
            });
        }

        const result = await pool.query(
            `SELECT id, full_name, username, email, phone, password_hash
             FROM users
             WHERE LOWER(email) = LOWER($1)
                OR LOWER(username) = LOWER($1)
             LIMIT 1`,
            [identifier.trim()]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                message: "Invalid username/email or password."
            });
        }

        const user = result.rows[0];
        const validPassword = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!validPassword) {
            return res.status(401).json({
                message: "Invalid username/email or password."
            });
        }

        req.session.user = {
            id: user.id,
            full_name: user.full_name,
            username: user.username,
            email: user.email,
            phone: user.phone
        };

        res.json({
            message: "Login successful!",
            user: req.session.user
        });

    } catch (error) {
        console.error("Login error:", error.message);
        res.status(500).json({
            message: "Login failed."
        });
    }
});


// MEMBER 1: Check Current Login
app.get("/api/auth/me", (req, res) => {
    if (!req.session.user) {
        return res.status(401).json({
            message: "Not logged in."
        });
    }

    res.json({ user: req.session.user });
});


// MEMBER 1: Logout
app.post("/api/auth/logout", (req, res) => {
    req.session.destroy((error) => {
        if (error) {
            return res.status(500).json({
                message: "Logout failed."
            });
        }

        res.clearCookie("connect.sid");

        res.json({
            message: "Logged out successfully."
        });
    });
});

// MEMBER 1: Protect routes that require login
function requireAuth(req, res, next) {
    if (!req.session.user) {
        return res.status(401).json({
            message: "Please log in to continue."
        });
    }

    next();
}

// MEMBER 1: View My Profile
app.get("/api/profile", requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT id, full_name, username, email, phone
             FROM users WHERE id = $1`,
            [req.session.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ message: "User not found." });
        }

        res.json({ user: result.rows[0] });
    } catch (error) {
        console.error("Profile error:", error.message);
        res.status(500).json({ message: "Could not load profile." });
    }
});

// MEMBER 1: Update My Profile
app.put("/api/profile", requireAuth, async (req, res) => {
    try {
        const { full_name, username, phone } = req.body;

        if (!full_name || !username) {
            return res.status(400).json({
                message: "Name and username are required."
            });
        }

        const result = await pool.query(
            `UPDATE users
             SET full_name = $1, username = $2, phone = $3
             WHERE id = $4
             RETURNING id, full_name, username, email, phone`,
            [
                full_name.trim(),
                username.trim(),
                phone || null,
                req.session.user.id
            ]
        );

        req.session.user = result.rows[0];

        res.json({
            message: "Profile updated successfully!",
            user: result.rows[0]
        });
    } catch (error) {
        if (error.code === "23505") {
            return res.status(409).json({
                message: "Username is already taken."
            });
        }

        console.error("Profile update error:", error.message);
        res.status(500).json({ message: "Profile update failed." });
    }
});

// MEMBER 1: View My Resources
app.get("/api/resources", requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT r.*
             FROM resources r
             JOIN businesses b ON r.business_id = b.id
             WHERE b.owner_user_id = $1
             ORDER BY r.created_at DESC`,
            [req.session.user.id]
        );

        res.json({
            resources: result.rows
        });
    } catch (error) {
        console.error("My resources error:", error.message);
        res.status(500).json({
            message: "Could not load your resources."
        });
    }
});

// MEMBER 1: Add a Resource
app.post("/api/resources", requireAuth, async (req, res) => {
    try {
        const {
            title, category, description,
            quantity, unit, price, area
        } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({
                message: "Resource title is required."
            });
        }

        const business = await pool.query(
            `SELECT id FROM businesses
             WHERE owner_user_id = $1
             LIMIT 1`,
            [req.session.user.id]
        );

        if (business.rows.length === 0) {
            return res.status(400).json({
                message: "Create your business profile first."
            });
        }

        const result = await pool.query(
            `INSERT INTO resources
             (business_id, title, category, description,
              quantity, unit, price, area)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING *`,
            [
                business.rows[0].id,
                title.trim(),
                category || null,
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
        console.error("Add resource error:", error.message);
        res.status(500).json({
            message: "Could not add resource."
        });
    }
});

// MEMBER 1: Edit My Resource
app.put("/api/resources/:id", requireAuth, async (req, res) => {
    try {
        const {
            title, category, description,
            quantity, unit, price, area
        } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({
                message: "Resource title is required."
            });
        }

        const result = await pool.query(
            `UPDATE resources r
             SET title = $1,
                 category = $2,
                 description = $3,
                 quantity = $4,
                 unit = $5,
                 price = $6,
                 area = $7
             FROM businesses b
             WHERE r.business_id = b.id
               AND b.owner_user_id = $8
               AND r.id = $9
             RETURNING r.*`,
            [
                title.trim(), category || null,
                description || null, quantity ?? null,
                unit || null, price ?? null, area || null,
                req.session.user.id, req.params.id
            ]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "Resource not found."
            });
        }

        res.json({
            message: "Resource updated successfully!",
            resource: result.rows[0]
        });
    } catch (error) {
        console.error("Edit resource error:", error.message);
        res.status(500).json({
            message: "Could not update resource."
        });
    }
});

// MEMBER 1: Delete My Resource
app.delete("/api/resources/:id", requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `DELETE FROM resources r
             USING businesses b
             WHERE r.business_id = b.id
               AND b.owner_user_id = $1
               AND r.id = $2
             RETURNING r.id`,
            [req.session.user.id, req.params.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "Resource not found."
            });
        }

        res.json({
            message: "Resource deleted successfully!"
        });
    } catch (error) {
        console.error("Delete resource error:", error.message);
        res.status(500).json({
            message: "Could not delete resource."
        });
    }
});

// MEMBER 1: User Dashboard
app.get("/api/dashboard", requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                b.id AS business_id,
                b.business_name,
                COUNT(r.id) AS total_resources,
                COUNT(r.id) FILTER (
                    WHERE r.status = 'active'
                ) AS active_resources
             FROM businesses b
             LEFT JOIN resources r ON r.business_id = b.id
             WHERE b.owner_user_id = $1
             GROUP BY b.id, b.business_name`,
            [req.session.user.id]
        );

        res.json({
            user: req.session.user,
            business: result.rows[0] || null,
            total_resources: Number(result.rows[0]?.total_resources || 0),
            active_resources: Number(result.rows[0]?.active_resources || 0)
        });
    } catch (error) {
        console.error("Dashboard error:", error.message);
        res.status(500).json({
            message: "Could not load dashboard."
        });
    }
});


// MEMBER 1: View My Business Profile
app.get("/api/business-profile", requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT * FROM businesses
             WHERE owner_user_id = $1
             ORDER BY id DESC LIMIT 1`,
            [req.session.user.id]
        );

        res.json({ business: result.rows[0] || null });
    } catch (error) {
        console.error("Business profile error:", error.message);
        res.status(500).json({
            message: "Could not load business profile."
        });
    }
});

// MEMBER 1: Create Business Profile
app.post("/api/business-profile", requireAuth, async (req, res) => {
    try {
        const { business_name, industry, city, area } = req.body;

        if (!business_name || !business_name.trim()) {
            return res.status(400).json({
                message: "Business name is required."
            });
        }

        const existing = await pool.query(
            `SELECT id FROM businesses
             WHERE owner_user_id = $1 LIMIT 1`,
            [req.session.user.id]
        );

        if (existing.rows.length > 0) {
            return res.status(409).json({
                message: "You already have a business profile."
            });
        }

        const result = await pool.query(
            `INSERT INTO businesses
             (owner_user_id, business_name, industry, city, area)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [
                req.session.user.id,
                business_name.trim(),
                industry || null,
                city || "Bengaluru",
                area || null
            ]
        );

        res.status(201).json({
            message: "Business profile created successfully!",
            business: result.rows[0]
        });
    } catch (error) {
        console.error("Business creation error:", error.message);
        res.status(500).json({
            message: "Business profile creation failed."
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
// MEMBER 1: Update Existing Business Profile
app.put("/api/business-profile", requireAuth, async (req, res) => {
    try {
        const { business_name, industry, city, area } = req.body;

        if (!business_name || !business_name.trim()) {
            return res.status(400).json({
                message: "Business name is required."
            });
        }

        const result = await pool.query(
            `UPDATE businesses
             SET business_name = $1,
                 industry = $2,
                 city = $3,
                 area = $4
             WHERE owner_user_id = $5
             RETURNING *`,
            [
                business_name.trim(),
                industry || null,
                city || "Bengaluru",
                area || null,
                req.session.user.id
            ]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "Business profile not found."
            });
        }

        res.json({
            message: "Business profile updated successfully!",
            business: result.rows[0]
        });

    } catch (error) {
        console.error("Business profile update error:", error.message);
        res.status(500).json({
            message: "Business profile update failed."
        });
    }
});


