import dotenv from "dotenv";

dotenv.config();

const mongoUrl = process.env.MONGO_DB || process.env.MONGO_URI;

if(!process.env.PORT) console.error("PORT is not defined in environment varible");
if(!process.env.NODE_ENVIRONMENT) console.error("NODE_ENVIRONMENT is not defined in environment varible");
if(!mongoUrl) console.error("MONGO_DB or MONGO_URI is not defined in environment varible");
if(!process.env.JWT_SECRET) console.error("JWT_SECRET is not defined in environment varible");
if(!process.env.YOUTUBE_API_KEY) console.error("Youtude API is not defined in environment varible");

const config = { 
    Port : process.env.PORT,
    NODE_ENVIRONMENT : process.env.NODE_ENVIRONMENT,
    mongo_url : mongoUrl,
    JWT_SECRET : process.env.JWT_SECRET,
    YOUTUBE_API_KEY : process.env.YOUTUBE_API_KEY
}

export default config;