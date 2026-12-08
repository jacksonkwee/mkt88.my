import AppHomeGate from "../../components/AppHomeGate";
import AppRuntimeGate from "../../components/AppRuntimeGate";

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <AppHomeGate initialOpen entry />
      {children}
      <AppRuntimeGate />
    </>
  );
}
