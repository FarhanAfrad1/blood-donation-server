const express = require('express');
const cors = require('cors')
const admin = require("firebase-admin");
require('dotenv').config()
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const app = express();
const port = process.env.PORT || 3000;


const decoded = Buffer.from(process.env.FIRE_KEY, 'base64').toString('utf-8');
const serviceAccount = JSON.parse(decoded);
// var serviceAccount = require("./blood-donation-firebase-token.json")

admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});

// middleware
app.use(express.json());
app.use(
    cors({
        origin: [
            "http://localhost:5173",
            "https://blood-donaiton.web.app",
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

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).send({ message: 'unauthorized access' });
    }
    const token = authHeader.split(" ")[1];


    try {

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

    if (req.user.email !== email) {
        return res.status(403).send({ message: "forbidden access" })
    }
    next();
}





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
        // Admin role verification
        const verifyAdmin = async (req, res, next) => {
            const requesterEmail = req.user.email;
            const user = await client.db("bloodDonationDB").collection("users").findOne({ email: requesterEmail });
            if (user?.role !== 'admin') {
                return res.status(403).send({ message: "Forbidden: Admins only" });
            }
            next();
        };
        const verifyAdminOrVolunteer = async (req, res, next) => {
            const requesterEmail = req.user.email;
            const user = await usersCollection.findOne({ email: requesterEmail });

            if (user?.role !== 'admin' && user?.role !== 'volunteer') {
                return res.status(403).send({ message: "Forbidden: Admin or Volunteer only" });
            }

            next();
        };

        // USER APIs
        app.post('/api/register', async (req, res) => {
            const user = req.body;
            user.role = "donor";
            user.status = "active";
            const result = await usersCollection.insertOne(user);
            res.send(result);
        });

        // Authenticated user: Update their own profile info
        app.put('/api/profile', verifyToken, async (req, res) => {
            const email = req.query?.email;
            const updates = req.body;

            // Prevent trying to update _id
            if (updates._id) {
                delete updates._id;
            }

            try {
                const result = await usersCollection.updateOne(
                    { email },
                    { $set: updates }
                );

                if (result.modifiedCount === 0) {
                    return res.status(400).send({ message: 'No changes made or user not found' });
                }

                res.send({ message: 'Profile updated successfully', result });
            } catch (err) {
                console.error("Error updating profile:", err);
                res.status(500).send({ message: "Internal Server Error" });
            }
        });


        app.get('/users', verifyToken, async (req, res) => {

            const email = req.query.email;

            const query = { email: email };
            const result = await usersCollection.findOne(query);

            res.send(result.role)
        })
        app.get('/get-users', verifyToken, async (req, res) => {

            const email = req.query.email;

            const query = { email: email };
            const result = await usersCollection.findOne(query);

            res.send(result)
        })

        // Admin dashboard statistics
        app.get('/api/admin-dashboard-stats', verifyToken, verifyAdminOrVolunteer, async (req, res) => {
            try {
                console.log("i am from volunteer")
                const [usersCount, donationsCount, blogsCount, funds] = await Promise.all([
                    usersCollection.estimatedDocumentCount(),
                    donationsCollection.estimatedDocumentCount(),
                    blogsCollection.countDocuments({ status: 'published' }),
                    fundsCollection.find().toArray()
                ]);

                const totalFundAmount = funds.reduce((sum, fund) => sum + (parseFloat(fund.amount) || 0), 0);

                res.send({
                    usersCount,
                    donationsCount,
                    blogsCount,
                    totalFundAmount
                });
            } catch (error) {
                console.error("Dashboard stats error:", error);
                res.status(500).send({ message: "Internal Server Error" });
            }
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

        app.get('/api/get-donations-admin', verifyToken, verifyAdmin, async (req, res) => {
            const donations = await donationsCollection.find().toArray();
            res.send(donations);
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
            const email = req.query?.email;

            const query = { requesterEmail: email };
            const donations = await donationsCollection.find(query).toArray();
            res.send(donations);
        });

        // admin: Update donation status (done, inprogress, canceled)
        app.patch('/api/donations/:id/status', verifyToken, async (req, res) => {
            const id = req.params.id;
            const { status } = req.body;
            const result = await donationsCollection.updateOne({ _id: new ObjectId(id) }, { $set: { status } });
            res.send(result);
        });
        // individual donation request getter

        app.get('/api/donations/:id', verifyToken, async (req, res) => {

            const result = await donationsCollection.findOne({ _id: new ObjectId(req.params.id) });
            res.send(result);
        });

        // Donor: Update their own donation request (only when status = "pending")
        app.put(
            "/api/donations/:id",
            verifyToken,
            async (req, res) => {
                const id = req.params.id;
                const email = req.user.email;              // from verifyToken()
                const updates = req.body;                  // e.g. { patientName, hospitalName, donationDate, ... }

                // Only allow editing if the request belongs to the user and is still pending
                const filter = {
                    _id: new ObjectId(id),
                    requesterEmail: email,
                    status: "pending",
                };
                const updateDoc = { $set: updates };

                try {
                    const result = await donationsCollection.updateOne(filter, updateDoc);
                    if (result.matchedCount === 0) {
                        return res
                            .status(403)
                            .send({ message: "Cannot edit this request (either not pending or not yours)" });
                    }
                    res.send(result);
                } catch (err) {
                    console.error("Error updating donation:", err);
                    res.status(500).send({ message: "Internal Server Error" });
                }
            }
        );


        // Donor: Delete own donation request
        app.delete('/api/donations/:id', verifyToken, async (req, res) => {
            const result = await donationsCollection.deleteOne({ _id: new ObjectId(req.params.id) });
            res.send(result);
        });

        // Admin/Volunteer: Get all donation requests
        app.get('/api/all-donations', verifyToken, verifyAdminOrVolunteer, async (req, res) => {

            const donations = await donationsCollection.find().toArray();
            res.send(donations);
        });

        // ------------------ BLOG MANAGEMENT ------------------

        // Admin: Create a new blog (default status: draft)
        app.post('/api/blogs', verifyToken, verifyAdminOrVolunteer, async (req, res) => {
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

        // Get all blogs (admin-only for dashboard)
        app.get('/api/blogs/admin', verifyToken, verifyAdminOrVolunteer, async (req, res) => {
            const blogs = await blogsCollection.find().toArray();
            res.send(blogs);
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
        // Public: Get individual published blogs
        app.get('/api/blogs/:id', async (req, res) => {
            const publishedBlogs = await blogsCollection.findOne({ _id: new ObjectId(req.params.id) });
            res.send(publishedBlogs);
        });

        // public search
        app.get('/api/search', async (req, res) => {

            try {
                const { bloodGroup, district, upazila } = req.query;

                if (!bloodGroup || !district || !upazila) {
                    return res.status(400).json({ message: 'Missing search filters' });
                }

                const query = {
                    bloodGroup,
                    district,
                    upazila,
                    role: "donor"
                };

                const donors = await usersCollection.find(query).toArray();

                res.status(200).json(donors);
            } catch (error) {
                console.error('Error during donor search:', error);
                res.status(500).json({ message: 'Server error while searching' });
            }
        });
        // pending donation for public
        app.get('/api/all-donations/public', async (req, res) => {
            const result = await donationsCollection.find({ status: "pending" }).toArray();
            res.send(result);
        })
        // app.get('/api/all-donations/public/:id', async (req, res) => {
        //     const result = await donationsCollection.find({ id: new ObjectId(req.params.id) }).toArray();
        //     res.send(result);
        // })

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



        // Endpoint to create PaymentIntent
        app.post('/api/create-payment-intent', verifyToken, async (req, res) => {
            const { amount } = req.body;
            if (!amount || amount <= 0) {
                return res.status(400).send({ message: "Invalid amount" });
            }

            const paymentIntent = await stripe.paymentIntents.create({
                amount: amount * 100, // Stripe works in cents
                currency: "usd",
                payment_method_types: ['card']
            });

            res.send({ clientSecret: paymentIntent.client_secret });
        });















        // Send a ping to confirm a successful connection
        // await client.db("admin").command({ ping: 1 });
        // console.log("Pinged your deployment. You successfully connected to MongoDB!");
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
