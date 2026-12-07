import Foundation

@main
struct ContactCardExportFileCheck {
    static func main() {
        let fileManager = FileManager.default
        let temporary = fileManager.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        defer { try? fileManager.removeItem(at: temporary) }

        require(
            ContactCardExportFile.directoryName == "xchain-contacts-export",
            "directoryName"
        )
        require(
            ContactCardExportFile.directory(in: temporary).lastPathComponent
                == "xchain-contacts-export",
            "directory(in:) ending in xchain-contacts-export"
        )

        let fileNameCases = [
            ("Ada Lovelace.vcf", "Ada Lovelace.vcf"),
            ("../../etc/passwd", "etc-passwd.vcf"),
            ("a/b\\c:d", "a-b-c-d.vcf"),
            ("  .hidden. ", "hidden.vcf"),
            ("", "contact.vcf"),
            ("///", "contact.vcf"),
            ("Card.VCF", "Card.VCF"),
            ("Ada\nLovelace", "Ada-Lovelace.vcf"),
        ]
        for (input, expected) in fileNameCases {
            require(
                ContactCardExportFile.safeFileName(input) == expected,
                "safeFileName \(String(reflecting: input))"
            )
        }

        let firstText = "BEGIN:VCARD\nFN:Zoë 東京\nEND:VCARD\n"
        let expectedDirectory = ContactCardExportFile.directory(in: temporary)
        let expectedURL = expectedDirectory.appendingPathComponent("Ada-Lovelace.vcf")
        let writtenURL: URL
        do {
            writtenURL = try ContactCardExportFile.write(
                firstText,
                fileName: "Ada/Lovelace",
                in: temporary,
                fileManager: fileManager
            )
        } catch {
            fail("write succeeds: \(error)")
        }
        require(writtenURL == expectedURL, "write returns the cleaned URL")
        require(
            (try? String(contentsOf: writtenURL, encoding: .utf8)) == firstText,
            "write stores exact UTF-8 text including non-ASCII"
        )
        let rootContents = tryOrFail("inspect temporary root") {
            try fileManager.contentsOfDirectory(at: temporary, includingPropertiesForKeys: nil)
        }
        require(
            rootContents.map(\.lastPathComponent) == [ContactCardExportFile.directoryName],
            "write stores nothing outside the export directory"
        )

        let secondText = "replacement é"
        do {
            _ = try ContactCardExportFile.write(
                secondText,
                fileName: "Ada/Lovelace",
                in: temporary,
                fileManager: fileManager
            )
        } catch {
            fail("second write succeeds: \(error)")
        }
        require(
            (try? String(contentsOf: expectedURL, encoding: .utf8)) == secondText,
            "second write to the same name replaces the first"
        )

        ContactCardExportFile.clear(in: temporary, fileManager: fileManager)
        require(
            !fileManager.fileExists(atPath: expectedDirectory.path),
            "clear removes the export directory and its files"
        )
        ContactCardExportFile.clear(in: temporary, fileManager: fileManager)
        require(
            !fileManager.fileExists(atPath: expectedDirectory.path),
            "second clear on a missing directory returns without a crash"
        )
    }

    private static func tryOrFail<T>(_ name: String, _ operation: () throws -> T) -> T {
        do {
            return try operation()
        } catch {
            fail("\(name): \(error)")
        }
    }

    private static func require(_ condition: @autoclosure () -> Bool, _ name: String) {
        if !condition() {
            fail(name)
        }
    }

    private static func fail(_ name: String) -> Never {
        FileHandle.standardError.write(Data("FAILED: \(name)\n".utf8))
        exit(1)
    }
}
