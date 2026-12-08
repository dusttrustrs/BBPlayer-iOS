import CoreText
import Foundation
import UIKit

enum OrpheusCustomFontManager {
    private static func resolveFileURL(from uri: String) -> URL? {
        let trimmed = uri.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        if trimmed.hasPrefix("file://") {
            if let parsed = URL(string: trimmed), FileManager.default.fileExists(atPath: parsed.path) {
                return parsed
            }
            let rawPath = String(trimmed.dropFirst("file://".count))
            let decoded = rawPath.removingPercentEncoding ?? rawPath
            let url = URL(fileURLWithPath: decoded)
            return FileManager.default.fileExists(atPath: url.path) ? url : nil
        }
        let url = URL(fileURLWithPath: trimmed)
        return FileManager.default.fileExists(atPath: url.path) ? url : nil
    }

    private struct FontCandidate {
        let familyName: String
        let postScriptName: String
        let displayName: String
    }

    static func registerFont(uri: String) -> [String: String]? {
        guard let fontURL = resolveFileURL(from: uri) else {
            return nil
        }

        var cfError: Unmanaged<CFError>?
        let registered = CTFontManagerRegisterFontsForURL(fontURL as CFURL, .process, &cfError)
        if !registered {
            if let err = cfError?.takeRetainedValue() {
                let code = CTFontManagerError(rawValue: CFErrorGetCode(err))
                if code != .alreadyRegistered && code != .duplicatedName {
                    return nil
                }
            } else {
                return nil
            }
        }

        guard let descriptors = CTFontManagerCreateFontDescriptorsFromURL(fontURL as CFURL) as? [CTFontDescriptor],
              !descriptors.isEmpty else {
            return nil
        }

        var candidates: [FontCandidate] = []
        candidates.reserveCapacity(descriptors.count)

        for descriptor in descriptors {
            let family = (CTFontDescriptorCopyAttribute(descriptor, kCTFontFamilyNameAttribute) as? String)?
                .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let psName = (CTFontDescriptorCopyAttribute(descriptor, kCTFontNameAttribute) as? String)?
                .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let dispName = (CTFontDescriptorCopyAttribute(descriptor, kCTFontDisplayNameAttribute) as? String)?
                .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if !family.isEmpty || !psName.isEmpty {
                candidates.append(
                    FontCandidate(
                        familyName: family.isEmpty ? psName : family,
                        postScriptName: psName.isEmpty ? family : psName,
                        displayName: dispName.isEmpty ? (family.isEmpty ? psName : family) : dispName
                    )
                )
            }
        }

        guard !candidates.isEmpty else {
            return nil
        }

        let validFamilyCandidates = candidates.filter { !UIFont.fontNames(forFamilyName: $0.familyName).isEmpty }
        let pool = validFamilyCandidates.isEmpty ? candidates : validFamilyCandidates

        let scTags = ["SC", "Hans", "CN", "GB"]
        let chosen = pool.first(where: { candidate in
            scTags.contains(where: { tag in
                candidate.familyName.localizedCaseInsensitiveContains(tag)
                    || candidate.postScriptName.localizedCaseInsensitiveContains(tag)
            })
        }) ?? pool[0]

        let resolvedFamily: String
        if !UIFont.fontNames(forFamilyName: chosen.familyName).isEmpty {
            resolvedFamily = chosen.familyName
        } else if UIFont(name: chosen.postScriptName, size: 14.0) != nil {
            resolvedFamily = chosen.postScriptName
        } else {
            resolvedFamily = chosen.familyName
        }

        return [
            "familyName": resolvedFamily,
            "postScriptName": chosen.postScriptName,
            "displayName": chosen.displayName,
        ]
    }

    static func unregisterFont(uri: String) -> Bool {
        guard let fontURL = resolveFileURL(from: uri) else {
            return false
        }
        var cfError: Unmanaged<CFError>?
        let unregistered = CTFontManagerUnregisterFontsForURL(fontURL as CFURL, .process, &cfError)
        if unregistered {
            return true
        }
        if let err = cfError?.takeRetainedValue(),
           let code = CTFontManagerError(rawValue: CFErrorGetCode(err)) {
            return code == .notRegistered || code == .inUse
        }
        return false
    }
}
