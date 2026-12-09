import styles from "@/app/page.module.css";

export default function SiteFooter() {
  return (
    <footer className={styles.footer}>
      Data by{" "}
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
        CoinGecko API
      </a>
      . On-chain data from Solana pools via CoinGecko. For information only, not financial advice.
    </footer>
  );
}
