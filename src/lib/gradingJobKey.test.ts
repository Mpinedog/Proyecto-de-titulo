import { beforeAll, describe, expect, it } from "vitest";
import { isValidJobKey, jobKey } from "./gradingJobKey";

describe("clave de los trabajos de corrección", () => {
    beforeAll(() => { process.env.SESSION_SECRET = "y".repeat(40); });

    it("acepta la clave del mismo trabajo", () => {
        expect(isValidJobKey("job-1", jobKey("job-1"))).toBe(true);
    });

    it("rechaza la clave de otro trabajo, una vacía o una alterada", () => {
        expect(isValidJobKey("job-2", jobKey("job-1"))).toBe(false);
        expect(isValidJobKey("job-1", null)).toBe(false);
        expect(isValidJobKey("job-1", "")).toBe(false);
        expect(isValidJobKey("job-1", jobKey("job-1").slice(0, -1) + "0")).toBe(jobKey("job-1").endsWith("0"));
    });
});
