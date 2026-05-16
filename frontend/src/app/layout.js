import "./globals.css";

export const metadata = {
  title: "Air Freight Escrow | Blockchain Payment System",
  description: "Blockchain-Based Escrow and Release System for Air Freight",
};

export default function RootLayout({ children }) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
