import axios from "axios";
import config from "../config/config.js";
 
const ytAPI = axios.create({
    baseURL: "https://www.googleapis.com/youtube/v3",
    params: {
        key: config.YOUTUBE_API_KEY
    } 
});

export default ytAPI;