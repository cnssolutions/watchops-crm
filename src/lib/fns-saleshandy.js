import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { checkNativeSaleshandy, runNativeSaleshandyTest } from "@/lib/saleshandy-native.server";

export const checkSaleshandy = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(({ context }) => checkNativeSaleshandy(context));

export const runSaleshandyTest = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ confirmOwnedInbox: z.literal(true) }))
  .handler(({ context }) => runNativeSaleshandyTest(context));
