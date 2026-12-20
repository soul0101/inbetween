import Link from "next/link";
import s from "./not-found.module.css";

export default function NotFound() {
  return (
    <main className={s.page}>
      <Link className={s.brand} href="/">
        Inbetween
      </Link>
      <div className={s.body}>
        <p className={s.line}>This page doesn&apos;t exist.</p>
        <Link className={s.back} href="/">
          Back to the studio
        </Link>
      </div>
    </main>
  );
}
