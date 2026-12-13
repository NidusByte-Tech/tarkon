cask "nidusbyte" do
  arch arm: "aarch64"

  version "1.0.3"
  # Fill sha256 from SHA256SUMS-macOS.txt after v1.0.3 GitHub Release publishes
  sha256 :no_check

  url "https://github.com/berksemerci/nidusbyte/releases/download/v#{version}/NidusByte_#{version}_#{arch}.dmg",
      verified: "github.com/berksemerci/nidusbyte/"
  name "NidusByte"
  desc "Local-first AI workspace for hardware-aware model discovery and offline execution"
  homepage "https://github.com/berksemerci/nidusbyte"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on arch: :arm64
  depends_on macos: ">= :sonoma"

  app "NidusByte.app"

  zap trash: [
    "~/Library/Application Support/io.nidusbyte.desktop",
    "~/Library/Caches/io.nidusbyte.desktop",
    "~/Library/Preferences/io.nidusbyte.desktop.plist",
    "~/Library/Saved Application State/io.nidusbyte.desktop.savedState",
  ]
end
