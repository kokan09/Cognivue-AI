import { createContext, useEffect, useState } from "react";
import {sign_up, sign_in, me, logout as logoutRequest} from "./service/auth.service.js";

export const authContext = createContext();

export function AuthContextProvider({children}){
    const [user, setUser] = useState(null);

    useEffect(() => {
        let cancelled = false;

        async function hydrateUser() {
            try {
                const response = await me();
                if (!cancelled && response?.success && response?.user) {
                    setUser(response.user);
                }
            } catch (err) {
                // Silently ignore 401 or network failures on hydration
                if (err?.response?.status !== 401) {
                    // No-op to avoid blocking app startup
                }
            }
        }

        hydrateUser();

        return () => {
            cancelled = true;
        };
    }, []);

    const sign_up_user = async function(data){
        try{
            const response = await sign_up(data);

            setUser(response);
            return response;
        }catch(err){
            console.error(err);
            throw err;
        }
    }

    const sign_in_user = async function(data){
        try{
            const response = await sign_in(data);

            setUser(response);
            return response;
        }catch(err){
            console.error(err);
            throw err;
        }
    }

    const logout = async function(){
        try{
            await logoutRequest();
        }catch(err){
            console.error(err);
        }finally{
            setUser(null);
        }
    }

    return <authContext.Provider value={{user, sign_up_user, sign_in_user, logout}}>
        {children}
    </authContext.Provider>
}