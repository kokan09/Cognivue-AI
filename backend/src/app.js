import express from "express";
import morgan from "morgan";
import config from "./config/config.js";
import cookieParser from "cookie-parser";
import cors from "cors";
import scraperRouter from "./routes/scraper.route.js";
import youtubeRoutes from "./routes/youtube.route.js";

//Routes
import authRouter from "./routes/auth.route.js";
import courseRoute from "./routes/course.route.js";
import knowledgeGraphRoutes from "./routes/knowledgeGraph.route.js";
import behaviorRoutes from "./routes/behavior.route.js";
import masteryRoutes from "./routes/mastery.route.js";
import frontierRoutes from "./routes/frontier.route.js";
import curiosityRoutes from "./routes/curiosity.route.js";
import collectiveCuriosityRoutes from "./routes/collectiveCuriosity.route.js";
import serendipityRoutes from "./routes/serendipity.route.js";

const app = express();

//Middleware
app.use(express.json());
app.use(cookieParser());
app.use(cors({
    origin: ['http://localhost:5173', 'http://localhost:5174'],
    credentials: true            
}));

if(config.NODE_ENVIRONMENT === "Production") app.use(morgan("combined"))
else app.use(morgan("dev"));

//Routes
app.use("/api/auth", authRouter);
app.use("/api/scraper", scraperRouter);
app.use("/api/courses", courseRoute);
app.use("/api/knowledge-graph", knowledgeGraphRoutes);
app.use("/api/youtube", youtubeRoutes);
app.use("/api/behavior", behaviorRoutes);
app.use("/api/mastery", masteryRoutes);
app.use("/api/frontier", frontierRoutes);
app.use("/api/curiosity", curiosityRoutes);
app.use("/api/collective-curiosity", collectiveCuriosityRoutes);
app.use("/api/serendipity", serendipityRoutes);

app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message : "Welcome to Cognivue Backend",
        time : new Date()
    });
});

export default app;