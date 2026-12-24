import Foundation

// 队列中所有有关 index 的操作都是以 backingQueue 为准的
class OrpheusQueueManager {
    private static let queueGroupingKey = "orpheus.queue.groupBundleShuffleEnabled"
    static weak var sharedActive: OrpheusQueueManager?

    static var isQueueGroupingEnabled: Bool {
        get {
            if UserDefaults.standard.object(forKey: queueGroupingKey) == nil {
                return true
            }
            return UserDefaults.standard.bool(forKey: queueGroupingKey)
        }
        set {
            UserDefaults.standard.set(newValue, forKey: queueGroupingKey)
        }
    }

    private let lock = NSRecursiveLock()
    private var backingQueue: [Track] = []
    private var shuffleIndices: [Int]?
    private var currentIndex: Int = -1 // This is ALWAYS the index in backingQueue
    private var pendingShuffleInit: Bool = false

    init() {
        Self.sharedActive = self
    }

    // MARK: - Static Global Helpers (invoked from ExpoOrpheusModule)

    static func setGroupingEnabledGlobal(_ enabled: Bool) {
        if let mgr = Self.sharedActive {
            mgr.setGroupingEnabled(enabled)
        } else {
            Self.isQueueGroupingEnabled = enabled
        }
        notifyQueueChanged()
    }

    static func groupTracksGlobal(at indices: [Int], title: String?) -> String {
        guard let mgr = Self.sharedActive else { return "" }
        let gid = mgr.groupTracks(at: indices, title: title)
        if !gid.isEmpty {
            notifyQueueChanged()
        }
        return gid
    }

    static func ungroupTracksGlobal(groupId: String) {
        guard let mgr = Self.sharedActive else { return }
        if mgr.ungroupTracks(groupId: groupId) {
            notifyQueueChanged()
        }
    }

    static func ungroupIndicesGlobal(at indices: [Int]) {
        guard let mgr = Self.sharedActive else { return }
        if mgr.ungroupIndices(indices) {
            notifyQueueChanged()
        }
    }

    static func renameGroupGlobal(groupId: String, title: String) {
        guard let mgr = Self.sharedActive else { return }
        if mgr.renameGroup(groupId: groupId, title: title) {
            notifyQueueChanged()
        }
    }

    private static func notifyQueueChanged() {
        if let mgr = Self.sharedActive {
            let snapshot = mgr.getQueue()
            GeneralStorage.shared.saveQueue(snapshot)
        }
        DispatchQueue.main.async {
            OrpheusPlayerManager.shared.onQueueChanged?()
        }
    }

    // MARK: - Getters

    func getQueue() -> [Track] {
        lock.lock()
        defer { lock.unlock() }
        return backingQueue
    }

    func getCurrentTrack() -> Track? {
        lock.lock()
        defer { lock.unlock() }
        guard currentIndex >= 0 && currentIndex < backingQueue.count else { return nil }
        return backingQueue[currentIndex]
    }

    func getCurrentIndex() -> Int {
        lock.lock()
        defer { lock.unlock() }
        return currentIndex
    }

    func getQueueCount() -> Int {
        lock.lock()
        defer { lock.unlock() }
        return backingQueue.count
    }

    func isShuffled() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return shuffleIndices != nil
    }

    // MARK: - Queue Operations

    func setQueue(_ tracks: [Track], startFromIndex: Int, inputShuffleMode: Bool) {
        lock.lock()
        defer { lock.unlock() }
        backingQueue = tracks

        if inputShuffleMode {
            let anchor: Int? = (startFromIndex >= 0 && startFromIndex < tracks.count) ? startFromIndex : nil
            let newShuffle = buildShuffledIndices(anchorBackingIndex: anchor)
            shuffleIndices = newShuffle
            pendingShuffleInit = false

            if let anchor = anchor {
                currentIndex = anchor
            } else {
                currentIndex = newShuffle.first ?? (tracks.isEmpty ? -1 : 0)
            }
        } else {
            shuffleIndices = nil
            pendingShuffleInit = false
            if tracks.isEmpty {
                currentIndex = -1
            } else if startFromIndex >= 0 && startFromIndex < tracks.count {
                currentIndex = startFromIndex
            } else {
                currentIndex = 0
            }
        }
    }

    func setShuffleMode(_ enabled: Bool) {
        lock.lock()
        defer { lock.unlock() }
        if enabled {
            if backingQueue.isEmpty {
                pendingShuffleInit = true
            } else if shuffleIndices == nil {
                generateShuffleIndices()
            }
        } else {
            shuffleIndices = nil
            pendingShuffleInit = false
        }
    }

    func setGroupingEnabled(_ enabled: Bool) {
        lock.lock()
        defer { lock.unlock() }
        Self.isQueueGroupingEnabled = enabled
        if shuffleIndices != nil && !backingQueue.isEmpty {
            let anchor: Int? = (currentIndex >= 0 && currentIndex < backingQueue.count) ? currentIndex : nil
            shuffleIndices = buildShuffledIndices(anchorBackingIndex: anchor)
        }
    }

    private func generateShuffleIndices() {
        guard !backingQueue.isEmpty else { return }
        let anchor: Int? = (currentIndex >= 0 && currentIndex < backingQueue.count) ? currentIndex : nil
        shuffleIndices = buildShuffledIndices(anchorBackingIndex: anchor)
    }

    private func buildShuffledIndices(anchorBackingIndex: Int?) -> [Int] {
        guard !backingQueue.isEmpty else { return [] }

        if !Self.isQueueGroupingEnabled {
            var newIndices = Array(0..<backingQueue.count).shuffled()
            if let anchor = anchorBackingIndex, anchor >= 0, anchor < backingQueue.count,
               let pos = newIndices.firstIndex(of: anchor) {
                newIndices.swapAt(0, pos)
            }
            return newIndices
        }

        var units: [[Int]] = []
        var groupUnitIndex: [String: Int] = [:]

        for i in 0..<backingQueue.count {
            if let gid = backingQueue[i].groupId, !gid.isEmpty {
                if let existingPos = groupUnitIndex[gid] {
                    units[existingPos].append(i)
                } else {
                    groupUnitIndex[gid] = units.count
                    units.append([i])
                }
            } else {
                units.append([i])
            }
        }

        if let anchor = anchorBackingIndex, anchor >= 0, anchor < backingQueue.count,
           let anchorUnitPos = units.firstIndex(where: { $0.contains(anchor) }) {
            let anchorBlock = units.remove(at: anchorUnitPos)
            var shuffledOthers = units.shuffled()
            shuffledOthers.insert(anchorBlock, at: 0)
            return shuffledOthers.flatMap { $0 }
        }

        return units.shuffled().flatMap { $0 }
    }

    func setRepeatMode(_ mode: RepeatMode) {
        // Queue manager might not need to store this if we pass it in next/prev methods
    }

    // MARK: - Group Mutations

    func groupTracks(at indices: [Int], title: String?) -> String {
        lock.lock()
        defer { lock.unlock() }

        let validSorted = Array(Set(indices.filter { $0 >= 0 && $0 < backingQueue.count })).sorted()
        guard validSorted.count >= 2 else { return "" }

        let selectedSet = Set(validSorted)
        let oldCurrentIndex = currentIndex
        let indexedItems = backingQueue.enumerated().map { (orig: $0.offset, track: $0.element) }

        let newGroupId = "custom::\(UUID().uuidString)"
        let trimmedTitle = title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let fallbackTitle = backingQueue[validSorted[0]].title?.trimmingCharacters(in: .whitespacesAndNewlines)
        let finalTitle = !trimmedTitle.isEmpty ? trimmedTitle : ((fallbackTitle?.isEmpty == false ? fallbackTitle! : "自定义分组"))

        let selectedItems: [(orig: Int, track: Track)] = validSorted.map { idx in
            var copy = indexedItems[idx].track
            copy.groupId = newGroupId
            copy.groupTitle = finalTitle
            return (orig: idx, track: copy)
        }

        var reordered = indexedItems.filter { !selectedSet.contains($0.orig) }
        let insertPos = min(validSorted[0], reordered.count)
        reordered.insert(contentsOf: selectedItems, at: insertPos)

        backingQueue = reordered.map { $0.track }
        cleanupOrphanCustomGroups()

        if oldCurrentIndex >= 0 {
            currentIndex = reordered.firstIndex(where: { $0.orig == oldCurrentIndex }) ?? (backingQueue.isEmpty ? -1 : 0)
        }

        if shuffleIndices != nil && !backingQueue.isEmpty {
            let anchor: Int? = (currentIndex >= 0 && currentIndex < backingQueue.count) ? currentIndex : nil
            shuffleIndices = buildShuffledIndices(anchorBackingIndex: anchor)
        }

        return newGroupId
    }

    func ungroupTracks(groupId: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard !groupId.isEmpty else { return false }

        var changed = false
        for i in 0..<backingQueue.count {
            if backingQueue[i].groupId == groupId {
                backingQueue[i].groupId = nil
                backingQueue[i].groupTitle = nil
                changed = true
            }
        }
        guard changed else { return false }

        if shuffleIndices != nil && !backingQueue.isEmpty {
            let anchor: Int? = (currentIndex >= 0 && currentIndex < backingQueue.count) ? currentIndex : nil
            shuffleIndices = buildShuffledIndices(anchorBackingIndex: anchor)
        }
        return true
    }

    func ungroupIndices(_ indices: [Int]) -> Bool {
        lock.lock()
        defer { lock.unlock() }

        let valid = Set(indices.filter { $0 >= 0 && $0 < backingQueue.count })
        guard !valid.isEmpty else { return false }

        var changed = false
        for idx in valid {
            if backingQueue[idx].groupId != nil {
                backingQueue[idx].groupId = nil
                backingQueue[idx].groupTitle = nil
                changed = true
            }
        }
        if cleanupOrphanCustomGroups() {
            changed = true
        }
        guard changed else { return false }

        if shuffleIndices != nil && !backingQueue.isEmpty {
            let anchor: Int? = (currentIndex >= 0 && currentIndex < backingQueue.count) ? currentIndex : nil
            shuffleIndices = buildShuffledIndices(anchorBackingIndex: anchor)
        }
        return true
    }

    func renameGroup(groupId: String, title: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !groupId.isEmpty, !trimmed.isEmpty else { return false }

        var changed = false
        for i in 0..<backingQueue.count {
            if backingQueue[i].groupId == groupId && backingQueue[i].groupTitle != trimmed {
                backingQueue[i].groupTitle = trimmed
                changed = true
            }
        }
        return changed
    }

    @discardableResult
    private func cleanupOrphanCustomGroups() -> Bool {
        var counts: [String: Int] = [:]
        for track in backingQueue {
            if let gid = track.groupId, gid.hasPrefix("custom::") {
                counts[gid, default: 0] += 1
            }
        }
        var changed = false
        for i in 0..<backingQueue.count {
            if let gid = backingQueue[i].groupId, gid.hasPrefix("custom::"), (counts[gid] ?? 0) < 2 {
                backingQueue[i].groupId = nil
                backingQueue[i].groupTitle = nil
                changed = true
            }
        }
        return changed
    }

    // MARK: - Navigation

    func getNextIndex(repeatMode: RepeatMode) -> Int? {
        lock.lock()
        defer { lock.unlock() }
        guard !backingQueue.isEmpty else { return nil }

        let playbackIndex = getPlaybackIndex(for: currentIndex)
        var nextPlaybackIndex = playbackIndex + 1

        if nextPlaybackIndex >= backingQueue.count {
            if repeatMode == .queue || repeatMode == .track {
                nextPlaybackIndex = 0
            } else {
                return nil
            }
        }

        return getBackingIndex(from: nextPlaybackIndex)
    }

    func getPreviousIndex(repeatMode: RepeatMode) -> Int? {
        lock.lock()
        defer { lock.unlock() }
        guard !backingQueue.isEmpty else { return nil }

        let playbackIndex = getPlaybackIndex(for: currentIndex)
        var prevPlaybackIndex = playbackIndex - 1

        if prevPlaybackIndex < 0 {
            if repeatMode == .queue || repeatMode == .track {
                prevPlaybackIndex = backingQueue.count - 1
            } else {
                return nil
            }
        }

        return getBackingIndex(from: prevPlaybackIndex)
    }

    func skipTo(backingIndex: Int) {
        lock.lock()
        defer { lock.unlock() }
        if backingIndex >= 0 && backingIndex < backingQueue.count {
            currentIndex = backingIndex
        }
    }

    /// Keeps the current track and its playback index unchanged while reversing only
    /// the tracks that have not played yet. Shuffle traversal has no stable direction.
    func reverseRemainingQueue() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard shuffleIndices == nil,
              currentIndex >= 0,
              currentIndex < backingQueue.count - 1 else {
            return false
        }

        let remainingRange = (currentIndex + 1)..<backingQueue.count
        backingQueue.replaceSubrange(
            remainingRange,
            with: backingQueue[remainingRange].reversed()
        )
        return true
    }

    // MARK: - Modification

    func moveTrack(fromIndex: Int, toIndex: Int) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard backingQueue.indices.contains(fromIndex),
              backingQueue.indices.contains(toIndex),
              fromIndex != toIndex else { return false }

        let track = backingQueue.remove(at: fromIndex)
        backingQueue.insert(track, at: toIndex)

        func shiftedIndex(_ index: Int) -> Int {
            if index == fromIndex { return toIndex }
            if fromIndex < toIndex && index > fromIndex && index <= toIndex { return index - 1 }
            if toIndex < fromIndex && index >= toIndex && index < fromIndex { return index + 1 }
            return index
        }

        currentIndex = shiftedIndex(currentIndex)
        shuffleIndices = shuffleIndices?.map(shiftedIndex)
        return true
    }

    func removeTrack(at backingIndex: Int) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard backingQueue.indices.contains(backingIndex) else { return false }

        let wasCurrent = (backingIndex == currentIndex)
        var removedShufflePos: Int? = nil

        if let indices = shuffleIndices, let pos = indices.firstIndex(of: backingIndex) {
            removedShufflePos = pos
        }

        backingQueue.remove(at: backingIndex)

        if let indices = shuffleIndices {
            var newIndices = indices.filter { $0 != backingIndex }
            newIndices = newIndices.map { $0 > backingIndex ? $0 - 1 : $0 }
            shuffleIndices = newIndices
        }

        if backingIndex < currentIndex {
            currentIndex -= 1
        } else if wasCurrent {
            if backingQueue.isEmpty {
                currentIndex = -1
            } else {
                if currentIndex >= backingQueue.count {
                    currentIndex = 0
                }
                if let indices = shuffleIndices, let removedPos = removedShufflePos {
                    if !indices.isEmpty {
                        let nextPos = removedPos < indices.count ? removedPos : 0
                        currentIndex = indices[nextPos]
                    } else {
                        currentIndex = -1
                    }
                }
            }
        }

        cleanupOrphanCustomGroups()
        return wasCurrent
    }

    func append(tracks: [Track]) {
        lock.lock()
        defer { lock.unlock() }
        let startIndex = backingQueue.count
        backingQueue.append(contentsOf: tracks)

        if pendingShuffleInit {
            generateShuffleIndices()
            pendingShuffleInit = false
        } else if var indices = shuffleIndices {
            if Self.isQueueGroupingEnabled {
                var newUnits: [[Int]] = []
                var groupUnitIndex: [String: Int] = [:]
                for offset in 0..<tracks.count {
                    let backingIdx = startIndex + offset
                    if let gid = tracks[offset].groupId, !gid.isEmpty {
                        if let existingPos = groupUnitIndex[gid] {
                            newUnits[existingPos].append(backingIdx)
                        } else {
                            groupUnitIndex[gid] = newUnits.count
                            newUnits.append([backingIdx])
                        }
                    } else {
                        newUnits.append([backingIdx])
                    }
                }
                indices.append(contentsOf: newUnits.flatMap { $0 })
            } else {
                indices.append(contentsOf: startIndex..<(startIndex + tracks.count))
            }
            shuffleIndices = indices
        }
    }

    func insertNext(track: Track) {
        lock.lock()
        defer { lock.unlock() }
        if backingQueue.isEmpty {
            backingQueue = [track]
            currentIndex = 0
            return
        }

        let insertIndex = currentIndex + 1
        backingQueue.insert(track, at: insertIndex)

        if var indices = shuffleIndices {
            for i in 0..<indices.count {
                if indices[i] >= insertIndex {
                    indices[i] += 1
                }
            }

            let currentPlaybackPos = getPlaybackIndex(for: currentIndex)
            let targetPlaybackPos = max(0, min(indices.count, currentPlaybackPos + 1))
            indices.insert(insertIndex, at: targetPlaybackPos)
            shuffleIndices = indices
        }
    }

    func clear() {
        lock.lock()
        defer { lock.unlock() }
        backingQueue.removeAll()
        shuffleIndices = nil
        currentIndex = -1
        pendingShuffleInit = false
    }

    // MARK: - Helpers

    private func getPlaybackIndex(for backingIndex: Int) -> Int {
        if let indices = shuffleIndices {
            return indices.firstIndex(of: backingIndex) ?? -1
        }
        return backingIndex
    }

    private func getBackingIndex(from playbackIndex: Int) -> Int? {
        if let indices = shuffleIndices {
            guard playbackIndex >= 0 && playbackIndex < indices.count else { return nil }
            return indices[playbackIndex]
        }
        guard playbackIndex >= 0 && playbackIndex < backingQueue.count else { return nil }
        return playbackIndex
    }
}
