const express = require('express');
const cors = require('cors')
const admin = require("firebase-admin");
require('dotenv').config()
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const app = express();
const port = process.env.PORT || 3000;


const decoded = Buffer.from(process.env.FIRE_KEY, 'base64').toString('utf-8');
const serviceAccount = JSON.parse(decoded);

admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});

// middleware
app.use(express.json());
app.use(
    cors({
        origin: [
            "http://localhost:5173",
            "https://product-recommendation-b8596.web.app",
        ],
        methods: [
            "GET",
            "POST",
            "PUT",
            "PATCH",
            "DELETE"
        ],
        credentials: true
    })
);

const verifyToken = async (req, res, next) => {

    const authHeader = req.headers?.authorization;
    console.log(authHeader.split(" ")[1])
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).send({ message: 'unauthorized access' });
    }
    const token = authHeader.split(" ")[1];

    try {
        console.log("i am trying")
        const decoded = await admin.auth().verifyIdToken(token);
        req.user = decoded;
        next();
    } catch (error) {
        console.log("i am in error")
        return res.status(401).send({ message: 'unauthorized access' })
    }

}

const verifyEmail = (req, res, next) => {

    const email = req?.query?.email || req.user.email;
    console.log(req.user.email, "email from firebase")
    if (req.user.email !== email) {
        return res.status(403).send({ message: "forbidden access" })
    }
    next();
}
// Admin role verification
const verifyAdmin = async (req, res, next) => {
    const requesterEmail = req.user.email;
    const user = await client.db("bloodDonationDB").collection("users").findOne({ email: requesterEmail });
    if (user?.role !== 'admin') {
        return res.status(403).send({ message: "Forbidden: Admins only" });
    }
    next();
};




const uri = `mongodb+srv://${process.env.MONGO_USER}:${process.env.MONGO_PASS}@cluster0.6twsrwn.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});

async function run() {
    try {

        const db = client.db("bloodDonationDB");
        const usersCollection = db.collection("users");
        const donationsCollection = db.collection("donationRequests");
        const blogsCollection = db.collection("blogs");
        const fundsCollection = db.collection("funds");

        // USER APIs
        app.post('/api/register', async (req, res) => {
            const user = req.body;
            user.role = "donor";
            user.status = "active";
            const result = await usersCollection.insertOne(user);
            res.send(result);
        });

        /* ========== API: Get All Users (Admin Only) ========== */
        app.get('/api/users', verifyToken, verifyAdmin, async (req, res) => {
            const users = await usersCollection.find().toArray();
            res.send(users);
        });

        /* ========== API: Block a User ========== */
        app.patch('/api/users/block/:email', verifyToken, verifyAdmin, async (req, res) => {
            const result = await usersCollection.updateOne({ email: req.params.email }, { $set: { status: "blocked" } });
            res.send(result);
        });

        /* ========== API: Unblock a User ========== */
        app.patch('/api/users/unblock/:email', verifyToken, verifyAdmin, async (req, res) => {
            const result = await usersCollection.updateOne({ email: req.params.email }, { $set: { status: "active" } });
            res.send(result);
        });

        /* ========== API: Make Volunteer ========== */
        app.patch('/api/users/make-volunteer/:email', verifyToken, verifyAdmin, async (req, res) => {
            const result = await usersCollection.updateOne({ email: req.params.email }, { $set: { role: "volunteer" } });
            res.send(result);
        });

        /* ========== API: Make Admin ========== */
        app.patch('/api/users/make-admin/:email', verifyToken, verifyAdmin, async (req, res) => {
            const result = await usersCollection.updateOne({ email: req.params.email }, { $set: { role: "admin" } });
            res.send(result);
        });


        // DONATION REQUEST APIs
        app.post('/api/donations', verifyToken, async (req, res) => {
            const email = req.user.email;
            const user = await usersCollection.findOne({ email });
            if (user?.status !== 'active') {
                return res.status(403).send({ message: 'Blocked users cannot create donation requests' });
            }
            const donation = req.body;
            donation.status = "pending";
            const result = await donationsCollection.insertOne(donation);
            res.send(result);
        });

        // Donor: Get their own donation requests
        app.get('/api/donations', verifyToken, async (req, res) => {
            const email = req.user.email;
            const query = { requesterEmail: email };
            const donations = await donationsCollection.find(query).toArray();
            res.send(donations);
        });

        // Donor or Volunteer: Update donation status (done, inprogress, canceled)
        app.patch('/api/donations/:id/status', verifyToken, async (req, res) => {
            const id = req.params.id;
            const { status } = req.body;
            const result = await donationsCollection.updateOne({ _id: new ObjectId(id) }, { $set: { status } });
            res.send(result);
        });


        // Donor: Delete own donation request
        app.delete('/api/donations/:id', verifyToken, async (req, res) => {
            const result = await donationsCollection.deleteOne({ _id: new ObjectId(req.params.id) });
            res.send(result);
        });

        // Admin/Volunteer: Get all donation requests
        app.get('/api/all-donations', verifyToken, verifyAdmin, async (req, res) => {
            const donations = await donationsCollection.find().toArray();
            res.send(donations);
        });

        // ------------------ BLOG MANAGEMENT ------------------

        // Admin: Create a new blog (default status: draft)
        app.post('/api/blogs', verifyToken, verifyAdmin, async (req, res) => {
            const blog = req.body;
            blog.status = "draft";
            const result = await blogsCollection.insertOne(blog);
            res.send(result);
        });

        // Admin: Publish a blog
        app.patch('/api/blogs/:id/publish', verifyToken, verifyAdmin, async (req, res) => {
            const result = await blogsCollection.updateOne({ _id: new ObjectId(req.params.id) }, { $set: { status: "published" } });
            res.send(result);
        });

        // Admin: Unpublish a blog
        app.patch('/api/blogs/:id/unpublish', verifyToken, verifyAdmin, async (req, res) => {
            const result = await blogsCollection.updateOne({ _id: new ObjectId(req.params.id) }, { $set: { status: "draft" } });
            res.send(result);
        });

        // Admin: Delete a blog
        app.delete('/api/blogs/:id', verifyToken, verifyAdmin, async (req, res) => {
            const result = await blogsCollection.deleteOne({ _id: new ObjectId(req.params.id) });
            res.send(result);
        });

        // Public: Get all published blogs
        app.get('/api/blogs', async (req, res) => {
            const publishedBlogs = await blogsCollection.find({ status: "published" }).toArray();
            res.send(publishedBlogs);
        });

        // ------------------ FUNDING ------------------

        // User: Give a fund (you’ll integrate Stripe in frontend)
        app.post('/api/funds', verifyToken, async (req, res) => {
            const fund = req.body;
            fund.userEmail = req.user.email;
            fund.date = new Date();
            const result = await fundsCollection.insertOne(fund);
            res.send(result);
        });

        // Admin: View all fundings
        app.get('/api/funds', verifyToken, verifyAdmin, async (req, res) => {
            const funds = await fundsCollection.find().toArray();
            res.send(funds);
        });














        // Send a ping to confirm a successful connection
        await client.db("admin").command({ ping: 1 });
        console.log("Pinged your deployment. You successfully connected to MongoDB!");
    } finally {

    }
}
run().catch(console.dir);


app.get('/', (req, res) => {
    res.send("hello world");
})

app.listen(port, () => {
    console.log(`app is running on ${port}`)
})
