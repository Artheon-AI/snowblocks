import { expect, it } from "vitest";

import { namesOf } from "@/features/native-blocks/crm/board/card-names";

it.each([
  ["Halden Robotics, pilot", "Halden Robotics", "Halden Robotics", "Pilot"],
  ["Halden Robotics: pilot", "Halden Robotics", "Halden Robotics", "Pilot"],
  ["Halden Robotics - pilot", "Halden Robotics", "Halden Robotics", "Pilot"],
  ["Halden Robotics – pilot, 2nd site", "Halden Robotics", "Halden Robotics", "Pilot, 2nd site"],
  ["Halden Robotics pilot", "Halden Robotics", "Halden Robotics", "Pilot"],
  ["Halden (pilot)", "Halden", "Halden", "(pilot)"],
  ["Øst, årsplan", "Øst", "Øst", "Årsplan"],
  // It is called like its company, and nobody reads that twice.
  ["Halden Robotics", "Halden Robotics", "Halden Robotics", ""],
  ["Halden Robotics, ", "Halden Robotics", "Halden Robotics", ""],
  // Another name only begins with the same letters.
  ["Haldenberg, pilot", "Halden", "Halden", "Haldenberg, pilot"],
  ["Halden-Nord, pilot", "Halden", "Halden", "Halden-Nord, pilot"],
  ["Halden’s pilot", "Halden", "Halden", "Halden’s pilot"],
  // The company got another name since.
  ["Halden Robotics, pilot", "Nordlys Robotics", "Nordlys Robotics", "Halden Robotics, pilot"],
  // Nobody is there, or whoever is there lies in the trash.
  ["Zed Alone, advice", undefined, "Zed Alone, advice", ""],
])("calls the card of “%s” at %s by “%s” and “%s”", (deal, company, title, rest) => {
  expect(namesOf(deal, company)).toEqual({ title, rest });
});
