import { configure } from "@testing-library/react";

// How long a test waits for something to appear. A second, the default, is too short on a computer
// that also compiles. A test that passes takes no longer.
configure({ asyncUtilTimeout: 10_000 });
