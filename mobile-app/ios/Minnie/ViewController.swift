import UIKit
import WebKit
import AVFoundation
import Speech

class ViewController: UIViewController, WKScriptMessageHandler, AVSpeechSynthesizerDelegate {
    private var webView: WKWebView!
    private let synthesizer = AVSpeechSynthesizer()
    private let speechRecognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-IN")) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    private let audioEngine = AVAudioEngine()
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 6/255, green: 11/255, blue: 20/255, alpha: 1)

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.userContentController.add(self, name: "minnie")

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 6/255, green: 11/255, blue: 20/255, alpha: 1)
        view.addSubview(webView)

        synthesizer.delegate = self

        if let indexUrl = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "www") {
            webView.loadFileURL(indexUrl, allowingReadAccessTo: indexUrl.deletingLastPathComponent())
        }

        SFSpeechRecognizer.requestAuthorization { _ in }
        AVAudioSession.sharedInstance().requestRecordPermission { _ in }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let type = body["type"] as? String else { return }

        switch type {
        case "speak":
            if let text = body["text"] as? String {
                speak(text)
            }
        case "listen":
            startListening()
        case "stop":
            stopAll()
        case "action":
            if let action = body["action"] as? [String: Any] {
                handleAction(action)
            }
        default:
            break
        }
    }

    private func evalJs(_ js: String) {
        DispatchQueue.main.async {
            self.webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func speak(_ text: String) {
        stopListeningOnly()
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        let utter = AVSpeechUtterance(string: text)
        utter.voice = AVSpeechSynthesisVoice(language: "en-IN") ?? AVSpeechSynthesisVoice(language: "en-US")
        utter.rate = 0.50
        utter.pitchMultiplier = 1.08
        synthesizer.stopSpeaking(at: .immediate)
        synthesizer.speak(utter)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        evalJs("window.__minnieSpeechDone && window.__minnieSpeechDone();")
    }

    private func startListening() {
        stopAll()
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .duckOthers])
        try? session.setActive(true, options: .notifyOthersOnDeactivation)

        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        self.recognitionRequest = req

        let inputNode = audioEngine.inputNode
        let format = inputNode.outputFormat(forBus: 0)
        inputNode.removeTap(onBus: 0)
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            req.append(buffer)
        }
        audioEngine.prepare()
        try? audioEngine.start()

        var latest = ""
        recognitionTask = speechRecognizer?.recognitionTask(with: req) { [weak self] result, error in
            guard let self = self else { return }
            if let res = result {
                latest = res.bestTranscription.formattedString
                let escaped = String(data: try! JSONSerialization.data(withJSONObject: latest, options: .fragmentsAllowed), encoding: .utf8) ?? "\"\""
                self.evalJs("window.__minnieSpeechPartial && window.__minnieSpeechPartial(\(escaped));")
                if res.isFinal {
                    self.stopListeningOnly()
                    self.evalJs("window.__minnieSpeechResult && window.__minnieSpeechResult(\(escaped));")
                }
            } else if error != nil {
                self.stopListeningOnly()
                if !latest.isEmpty {
                    let escaped = String(data: try! JSONSerialization.data(withJSONObject: latest, options: .fragmentsAllowed), encoding: .utf8) ?? "\"\""
                    self.evalJs("window.__minnieSpeechResult && window.__minnieSpeechResult(\(escaped));")
                } else {
                    self.evalJs("window.__minnieSpeechError && window.__minnieSpeechError('');")
                }
            }
        }
    }

    private func stopListeningOnly() {
        if audioEngine.isRunning {
            audioEngine.stop()
            audioEngine.inputNode.removeTap(onBus: 0)
        }
        recognitionRequest?.endAudio()
        recognitionRequest = nil
        recognitionTask?.cancel()
        recognitionTask = nil
    }

    private func stopAll() {
        stopListeningOnly()
        synthesizer.stopSpeaking(at: .immediate)
    }

    private func handleAction(_ action: [String: Any]) {
        guard let kind = action["type"] as? String else { return }
        DispatchQueue.main.async {
            var urlString: String?
            switch kind {
            case "make_call":
                if let t = action["target"] as? String {
                    let clean = t.filter { $0.isNumber || $0 == "+" }
                    if !clean.isEmpty { urlString = "tel://\(clean)" }
                }
            case "send_email":
                let to = (action["to"] as? String ?? "").addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
                let sub = (action["subject"] as? String ?? "").addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
                let body = (action["body"] as? String ?? "").addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
                urlString = "mailto:\(to)?subject=\(sub)&body=\(body)"
            case "send_sms":
                let to = (action["to"] as? String ?? "").addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
                urlString = "sms:\(to)"
            case "play_music":
                let q = (action["query"] as? String ?? "").addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
                urlString = "https://www.youtube.com/results?search_query=\(q)"
            case "web_search":
                let q = (action["query"] as? String ?? "").addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
                urlString = "https://www.google.com/search?q=\(q)"
            case "open_url":
                urlString = action["url"] as? String
            case "open_app":
                let app = ((action["app"] as? String) ?? "").lowercased()
                let map: [String: String] = [
                    "whatsapp": "whatsapp://",
                    "spotify": "spotify://",
                    "youtube": "youtube://",
                    "instagram": "instagram://",
                    "maps": "maps://",
                    "google maps": "comgooglemaps://",
                    "mail": "mailto:",
                    "gmail": "googlegmail://",
                    "settings": UIApplication.openSettingsURLString
                ]
                urlString = map.first(where: { app.contains($0.key) })?.value
            default:
                break
            }
            if let s = urlString, let url = URL(string: s) {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            }
        }
    }
}
