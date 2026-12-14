import { createServerFn } from "@tanstack/react-start";
import { requireUser } from "@/lib/auth-middleware";

// Every CRM server function requires a signed-in caller; role checks happen inside each handler.
export const crmFn = (method = "POST") => createServerFn({ method }).middleware([requireUser]);