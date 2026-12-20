import { Suspense } from "react";
import CharacterScreen from "@/components/character/CharacterScreen";

async function Character({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CharacterScreen id={decodeURIComponent(id)} />;
}

export default function Page(props: PageProps<"/cast/[id]">) {
  return (
    <Suspense fallback={null}>
      <Character params={props.params} />
    </Suspense>
  );
}
