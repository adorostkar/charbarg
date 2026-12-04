import { LayoutProvider } from "./layout/LayoutMode.tsx";

export function App() {
  return (
    <LayoutProvider>
      <h1 className="heading">Charbarg</h1>
    </LayoutProvider>
  );
}
