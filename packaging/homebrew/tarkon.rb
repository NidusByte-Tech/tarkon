cask "tarkon" do
  arch arm: "aarch64"

  version "1.2.1"
  # Fill sha256 from SHA256SUMS-macOS.txt after v1.2.1 GitHub Release publishes
  sha256 :no_check

  url "https://github.com/berksemerci/nidusbyte/releases/download/v#{version}/Tarkon_#{version}_#{arch}.dmg",
      verified: "github.com/berksemerci/nidusbyte/"
  name "Tarkon"
  desc "Local-first AI workspace for hardware-aware model discovery and offline execution (by NidusByte)"
  homepage "https://github.com/berksemerci/nidusbyte"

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
