import { testDatabasesSetup, testsOnPostgres } from "./test-database.js";

export default async () => (testsOnPostgres() ? testDatabasesSetup("store") : undefined);
