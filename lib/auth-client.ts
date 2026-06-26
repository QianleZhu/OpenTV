import { createAuthClient } from "better-auth/react"
import { organizationClient, emailOTPClient } from "better-auth/client/plugins"

export const authClient = createAuthClient({
  plugins: [emailOTPClient(), organizationClient()],
})

export const { signIn, signUp, signOut, useSession } = authClient
