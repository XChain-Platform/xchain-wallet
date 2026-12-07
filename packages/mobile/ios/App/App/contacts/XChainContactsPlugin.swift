// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Capacitor
import Contacts
import ContactsUI
import UIKit

@objc(XChainContactsPlugin)
public class XChainContactsPlugin: CAPPlugin, CAPBridgedPlugin,
    CNContactPickerDelegate, UIDocumentPickerDelegate {

    public let identifier = "XChainContactsPlugin"
    public let jsName = "XChainContacts"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveCard", returnType: CAPPluginReturnPromise),
    ]

    private var pickCall: CAPPluginCall?
    private var saveCall: CAPPluginCall?
    private var exportURL: URL?

    public override func load() {
        ContactCardExportFile.clear(in: FileManager.default.temporaryDirectory)
    }

    @objc public func pick(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self, let presenter = self.bridge?.viewController else {
                call.reject("No view controller is available.")
                return
            }
            guard self.pickCall == nil else {
                call.reject("A contact picker is already open.")
                return
            }

            let picker = CNContactPickerViewController()
            picker.delegate = self
            self.pickCall = call
            presenter.present(picker, animated: true)
        }
    }

    public func contactPicker(_ picker: CNContactPickerViewController, didSelect contact: CNContact) {
        pickCall?.resolve(
            PickedContactMapper.record(
                from: contact,
                isKeyAvailable: contact.isKeyAvailable
            )
        )
        pickCall = nil
    }

    public func contactPickerDidCancel(_ picker: CNContactPickerViewController) {
        pickCall?.resolve(["cancelled": true])
        pickCall = nil
    }

    @objc public func saveCard(_ call: CAPPluginCall) {
        guard let text = call.getString("text") else {
            call.reject("UNWRITABLE")
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self, let presenter = self.bridge?.viewController else {
                call.reject("No view controller is available.")
                return
            }
            guard self.saveCall == nil else {
                call.reject("A document picker is already open.")
                return
            }

            do {
                let url = try ContactCardExportFile.write(
                    text,
                    fileName: call.getString("fileName") ?? "contact.vcf",
                    in: FileManager.default.temporaryDirectory
                )
                let picker = UIDocumentPickerViewController(
                    forExporting: [url],
                    asCopy: true
                )
                picker.delegate = self
                self.saveCall = call
                self.exportURL = url
                presenter.present(picker, animated: true)
            } catch {
                call.reject("UNWRITABLE")
            }
        }
    }

    public func documentPicker(
        _ controller: UIDocumentPickerViewController,
        didPickDocumentsAt urls: [URL]
    ) {
        finishExport(saved: true)
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finishExport(saved: false)
    }

    private func finishExport(saved: Bool) {
        if let exportURL {
            try? FileManager.default.removeItem(at: exportURL)
        }
        exportURL = nil
        saveCall?.resolve(["saved": saved])
        saveCall = nil
    }
}
