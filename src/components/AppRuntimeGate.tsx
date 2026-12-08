"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { isCapacitorApp } from "../lib/is-capacitor-app";

const AppRuntime = dynamic(() => import("./AppRuntime"), { ssr: false });

export default function AppRuntimeGate() {
  const [install, setInstall] = useState(false);
  useEffect(() => setInstall(isCapacitorApp()), []);
  return install ? <AppRuntime /> : null;
}
