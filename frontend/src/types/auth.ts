/** A logged-in account (only DMs need one). Matches backend/auth_routes.py. */
export interface User {
    id: string;
    email: string;
    display_name: string;
}
