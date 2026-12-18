import express from "express";
import {authControllerRegister, authControllerLogin, authControllerMe, authControllerLogout} from "../controllers/auth.controller.js";
import {authValidateSignUp, authValidateSignIn} from "../validator/auth.validator.js";
import {verifyToken} from "../middleware/auth.middleware.js";

const authRouter = express.Router();

authRouter.post("/sign-up", authValidateSignUp, authControllerRegister);
authRouter.post("/sign-in", authValidateSignIn, authControllerLogin);
authRouter.get("/me", verifyToken, authControllerMe);
authRouter.post("/logout", authControllerLogout);

export default authRouter;