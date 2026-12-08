"use client";

import AppNotifications from "./AppNotifications";
import ResultAlerts from "./ResultAlerts";
import PushRegister from "./PushRegister";
import LiveKnock from "./LiveKnock";
import LiveSound from "../lib/LiveSound";

/** App-only background services, split out of the public website bundle. */
export default function AppRuntime() {
  return (
    <>
      <AppNotifications />
      <ResultAlerts />
      <PushRegister />
      <LiveKnock />
      <LiveSound />
    </>
  );
}
