// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation

enum ContactCardExportFile {
    static let directoryName = "xchain-contacts-export"

    static func directory(in temporary: URL) -> URL {
        temporary.appendingPathComponent(directoryName, isDirectory: true)
    }

    static func safeFileName(_ fileName: String) -> String {
        let unsafe = CharacterSet(charactersIn: "\\/:*?\"<>|")
            .union(.controlCharacters)
        var cleaned = ""
        var replacingUnsafeRun = false

        for scalar in fileName.unicodeScalars {
            if unsafe.contains(scalar) {
                if !replacingUnsafeRun {
                    cleaned.append("-")
                }
                replacingUnsafeRun = true
            } else {
                cleaned.unicodeScalars.append(scalar)
                replacingUnsafeRun = false
            }
        }

        let trimCharacters = CharacterSet(charactersIn: ".-")
            .union(.whitespacesAndNewlines)
        cleaned = cleaned.trimmingCharacters(in: trimCharacters)
        if cleaned.isEmpty {
            cleaned = "contact"
        }
        return cleaned.lowercased().hasSuffix(".vcf") ? cleaned : "\(cleaned).vcf"
    }

    static func write(
        _ text: String,
        fileName: String,
        in temporary: URL,
        fileManager: FileManager = .default
    ) throws -> URL {
        let directoryURL = directory(in: temporary)
        try fileManager.createDirectory(at: directoryURL, withIntermediateDirectories: true)
        let fileURL = directoryURL.appendingPathComponent(safeFileName(fileName))
        try text.write(to: fileURL, atomically: true, encoding: .utf8)
        return fileURL
    }

    static func clear(in temporary: URL, fileManager: FileManager = .default) {
        let directoryURL = directory(in: temporary)
        if fileManager.fileExists(atPath: directoryURL.path) {
            try? fileManager.removeItem(at: directoryURL)
        }
    }
}
