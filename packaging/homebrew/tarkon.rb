cask "tarkon" do
  arch arm: "aarch64"

  version "1.2.3"
  # Fill sha256 from SHA256SUMS-macOS.txt after v1.2.3 GitHub Release publishes
  sha256 :no_check

  url "https://github.com/NidusByte-Tech/tarkon/releases/download/v#{version}/Tarkon_#{version}_#{arch}.dmg",
      verified: "github.com/NidusByte-Tech/tarkon/"
  name "Tarkon"
  desc "Local-first AI workspace for hardware-aware model discovery and offline execution (by NidusByte)"
  homepage "https://github.com/NidusByte-Tech/tarkon"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on arch: :arm64
  depends_on macos: ">= :sonoma"

  app "Tarkon.app"

  zap trash: [
    "~/Library/Application Support/io.nidusbyte.tarkon",
    "~/Library/Caches/io.nidusbyte.tarkon",
    "~/Library/Preferences/io.nidusbyte.tarkon.plist",
    "~/Library/Saved Application State/io.nidusbyte.tarkon.savedState",
  ]
end
