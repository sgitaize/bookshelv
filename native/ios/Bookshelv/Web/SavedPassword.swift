import AuthenticationServices
import UIKit

/// Gespeichertes Passwort für die Anmeldeseite. Die Seite läuft in der App unter 127.0.0.1, dort bietet iOS die Zugangsdaten
/// der Instanz nicht an. Die Auswahl des Systems kennt sie über Associated Domains (Bookshelv.entitlements).
@MainActor
final class SavedPassword: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    static let shared = SavedPassword()

    /// Nur diese Adresse steht in den Berechtigungen. Einer anderen Instanz darf ihr Passwort nie übergeben werden.
    static func available(for instance: String?) -> Bool {
        guard let instance, let u = URL(string: instance) else { return false }
        return u.scheme == "https" && u.host == URL(string: AppModel.defaultInstance)?.host && u.port == nil
    }

    private var controller: ASAuthorizationController?
    private var done: ((ASPasswordCredential?) -> Void)?

    /// `quiet`: ungefragt beim Öffnen – ohne gespeicherte Zugangsdaten erscheint dann gar nichts
    func request(quiet: Bool, done: @escaping (ASPasswordCredential?) -> Void) {
        guard controller == nil else { return }
        let c = ASAuthorizationController(authorizationRequests: [ASAuthorizationPasswordProvider().createRequest()])
        c.delegate = self
        c.presentationContextProvider = self
        controller = c
        self.done = done
        if quiet { c.performRequests(options: .preferImmediatelyAvailableCredentials) } else { c.performRequests() }
    }

    private func finish(_ credential: ASPasswordCredential?) {
        let d = done
        controller = nil
        done = nil
        d?(credential)
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        finish(authorization.credential as? ASPasswordCredential)
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) { finish(nil) }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        return windows.first(where: \.isKeyWindow) ?? windows.first ?? ASPresentationAnchor()
    }
}
