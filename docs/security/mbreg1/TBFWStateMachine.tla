---- MODULE TBFWStateMachine ----
\* Normative candidate baseline: MBREG1 TBFW contract PR #45 at 4f61da11de12a051ac3b8167c73956ce372b8d37.
EXTENDS Naturals, FiniteSets, Sequences, TLC

CONSTANTS
    Partitions, OperationIds, RequestIds, PayloadDigests, RequestDigests,
    EventDigests, ProofDigests, MonitorMembers, CandidateKeyIds,
    QuorumSize, MaxFaults, ChosenMonitorQuorum, RevokedKeys,
    MonitorAvailable, WitnessAvailable, ActivationAuthorizedPartitions

NoOp == "NO_OP"

HeadType == [partition : Partitions, version : Nat, payloadDigest : PayloadDigests,
 sequence : Nat, predecessorEventDigest : EventDigests, eventDigest : EventDigests]
EventType == [head : HeadType, requestId : RequestIds \cup {"GENESIS"},
 requestDigest : RequestDigests \cup {"GENESIS"}]
ReceiptType == [requestDigest : RequestDigests, eventDigest : EventDigests,
 bundleVersion : Nat, sequence : Nat]
CheckpointType == [head : HeadType, proofDigest : ProofDigests, signers : SUBSET MonitorMembers]
CommitAuditType == [expectedHead : HeadType, expectedProof : ProofDigests,
 previousHead : HeadType, previousProof : ProofDigests, resultingHead : HeadType]
RotationAdmissionType == [bundleVersion : Nat, bundleDigest : PayloadDigests,
 checkpointProofDigest : ProofDigests]
NoReceipt == [requestDigest |-> "rd-none", eventDigest |-> "e-none", bundleVersion |-> 0, sequence |-> 0]
NoRotationAdmission == [bundleVersion |-> 0, bundleDigest |-> "d0", checkpointProofDigest |-> "proof0"]

FreezeModes == {"OPEN", "FROZEN_UNWITNESSED", "FROZEN_EQUIVOCATION",
 "FROZEN_DIVERGENT", "FROZEN_ROLLBACK", "FROZEN_FLOOR_UNAVAILABLE",
 "FROZEN_FRESHNESS_UNAVAILABLE", "FROZEN_RECOVERY_INTEGRITY"}
OutcomeValues == {"NOT_SUBMITTED", "PENDING", "ACCEPTED", "IDEMPOTENT",
 "IDEMPOTENT_RETRY", "COMMITTED_UNWITNESSED", "COMMITTED_SUPERSEDED",
 "AUTHORITY_UNPINNED", "SIGNATURE_INVALID", "SCOPE_POLICY_MISMATCH",
 "VERSION_ROLLBACK", "VERSION_EQUIVOCATION", "CAS_CONFLICT",
 "REQUEST_ID_COLLISION", "FLOOR_UNAVAILABLE", "ROLLBACK_DETECTED",
 "DIVERGENCE", "REVOKED_KEY_REJECTED", "FRESHNESS_PROOF_UNAVAILABLE",
 "INDEPENDENCE_GATE_FAILED", "EXACT_HEAD_BINDING_REQUIRED",
 "RECOVERY_DECREMENT_REJECTED"}
RejectedOutcomes == {"AUTHORITY_UNPINNED", "SIGNATURE_INVALID", "SCOPE_POLICY_MISMATCH",
 "VERSION_ROLLBACK", "VERSION_EQUIVOCATION", "CAS_CONFLICT", "REQUEST_ID_COLLISION",
 "FLOOR_UNAVAILABLE", "ROLLBACK_DETECTED", "DIVERGENCE", "REVOKED_KEY_REJECTED",
 "FRESHNESS_PROOF_UNAVAILABLE", "INDEPENDENCE_GATE_FAILED",
 "EXACT_HEAD_BINDING_REQUIRED", "RECOVERY_DECREMENT_REJECTED"}
IncidentValues == OutcomeValues \cup {"NONE"}
QuorumSets == {q \in SUBSET MonitorMembers : Cardinality(q) >= QuorumSize}
QuorumIntersection == \A q1 \in QuorumSets : \A q2 \in QuorumSets :
 Cardinality(q1 \cap q2) > MaxFaults
QuorumAvailability == QuorumSize <= Cardinality(MonitorMembers) - MaxFaults
ChosenQuorumValid == ChosenMonitorQuorum \subseteq MonitorMembers /\
 Cardinality(ChosenMonitorQuorum) >= QuorumSize

GenesisHead(p) == [partition |-> p, version |-> 7, payloadDigest |-> "d0",
 sequence |-> 12, predecessorEventDigest |-> "g0", eventDigest |-> "e0"]
GenesisEvent(p) == [head |-> GenesisHead(p), requestId |-> "GENESIS",
 requestDigest |-> "GENESIS"]
DefaultPartition == CHOOSE p \in Partitions : TRUE
NoCommitAudit == [expectedHead |-> GenesisHead(DefaultPartition), expectedProof |-> "proof0", previousHead |-> GenesisHead(DefaultPartition), previousProof |-> "proof0", resultingHead |-> GenesisHead(DefaultPartition)]

OperationKind == [op \in OperationIds |->
 IF op \in {"rotationBad", "rotationGood"} THEN "ROTATE"
 ELSE IF op = "recoveryDecrement" THEN "RECOVERY" ELSE "ADVANCE"]
OperationPartition == [op \in OperationIds |->
 IF op \in {"scopeBad", "floorUnavailable"} THEN "p2" ELSE "p1"]
RequestIdFor == [op \in OperationIds |->
 IF op \in {"advance1", "retry1", "collision1"} THEN "req1"
 ELSE IF op \in {"rotationBad", "rotationGood", "floorUnavailable"} THEN "req3"
 ELSE "req2"]
RequestDigestFor == [op \in OperationIds |->
 CASE op = "advance1" -> "rd1"
 [] op = "advance2" -> "rd2"
 [] op = "retry1" -> "rd1"
 [] op = "collision1" -> "rd3"
 [] op = "scopeBad" -> "rd4"
 [] op = "authorityBad" -> "rd5"
 [] op = "signatureBad" -> "rd6"
 [] op = "rollback" -> "rd7"
 [] op = "equalSame" -> "rd4"
 [] op = "equalDifferent" -> "rd5"
 [] op = "revokedKey" -> "rd6"
 [] op = "independenceBad" -> "rd7"
 [] OTHER -> "rd8"]
ExpectedHeadFor == [op \in OperationIds |->
 IF op = "advance2"
 THEN [partition |-> "p1", version |-> 8, payloadDigest |-> "d1", sequence |-> 13, predecessorEventDigest |-> "e0", eventDigest |-> "e1"]
 ELSE GenesisHead(OperationPartition[op])]
ExpectedProofFor == [op \in OperationIds |-> IF op = "advance2" THEN "proof1" ELSE "proof0"]
CandidateVersionFor == [op \in OperationIds |->
 IF op = "advance2" THEN 9
 ELSE IF op \in {"advance1", "retry1", "scopeBad", "authorityBad",
 "signatureBad", "revokedKey", "independenceBad", "floorUnavailable"} THEN 8
 ELSE IF op = "collision1" THEN 9
 ELSE IF op \in {"rollback", "recoveryDecrement"} THEN 6 ELSE 7]
CandidateDigestFor == [op \in OperationIds |->
 IF op = "equalSame" THEN "d0" ELSE IF op \in {"advance2", "collision1"} THEN "d2" ELSE "d1"]
AuthorityPinnedFor == [op \in OperationIds |-> op # "authorityBad"]
SignatureValidFor == [op \in OperationIds |-> op # "signatureBad"]
ScopeValidFor == [op \in OperationIds |-> op # "scopeBad"]
PolicyValidFor == [op \in OperationIds |-> TRUE]
IndependenceValidFor == [op \in OperationIds |-> op # "independenceBad"]
CandidateKeyIdFor == [op \in OperationIds |->
 IF op = "revokedKey" THEN "key-revoked" ELSE "key-active"]
CandidateKeyStatusFor == [op \in OperationIds |-> "PREAUTHORIZED"]
RotationVersionFor == [op \in OperationIds |->
 IF op = "rotationBad" THEN 6 ELSE IF op = "rotationGood" THEN 7 ELSE 0]
RotationDigestFor == [op \in OperationIds |-> IF op = "rotationBad" THEN "d1" ELSE "d0"]
EventDigestFor == [op \in OperationIds |->
 CASE op = "advance1" -> "e1"
 [] op = "advance2" -> "e2"
 [] op = "retry1" -> "e3"
 [] op = "collision1" -> "e4"
 [] op = "scopeBad" -> "e5"
 [] op = "authorityBad" -> "e6"
 [] op = "signatureBad" -> "e7"
 [] op = "rollback" -> "e8"
 [] op = "equalSame" -> "e9"
 [] op = "equalDifferent" -> "e10"
 [] op = "revokedKey" -> "e11"
 [] op = "independenceBad" -> "e12"
 [] op = "rotationBad" -> "e13"
 [] op = "rotationGood" -> "e14"
 [] OTHER -> "e15"]
ProofDigestFor == [e \in EventDigests |->
 CASE e \in {"g0", "e0"} -> "proof0"
 [] e \in {"e1", "e6", "e11"} -> "proof1"
 [] e \in {"e2", "e7", "e12"} -> "proof2"
 [] e \in {"e3", "e8", "e13"} -> "proof3"
 [] e \in {"e4", "e9", "e14"} -> "proof4"
 [] OTHER -> "proof5"]

NonDecreasing(s) == \A i \in 1..Len(s) : \A j \in 1..Len(s) : i <= j => s[i] <= s[j]

VARIABLES head, monitorCheckpoint, witnessHead, eventHistory, monitorHistory,
 witnessHistory, requestLedger, freeze, rotationAllowed, rotationAdmission,
 rootActivated, rootActivationEvidence, pending, outcome, mutationCount, latestCommitOp, commitAudit,
 partitionIncident
vars == <<head, monitorCheckpoint, witnessHead, eventHistory, monitorHistory,
 witnessHistory, requestLedger, freeze, rotationAllowed, rotationAdmission,
 rootActivated, rootActivationEvidence, pending, outcome, mutationCount, latestCommitOp, commitAudit,
 partitionIncident>>
Last(s) == s[Len(s)]
LastHead(p) == Last(eventHistory[p]).head
ExternalFloor(p) == IF Last(monitorHistory[p]) <= Last(witnessHistory[p]) THEN Last(monitorHistory[p]) ELSE Last(witnessHistory[p])
ExternalHeadsAgree(p) ==
 /\ monitorCheckpoint[p].head = witnessHead[p]
 /\ monitorCheckpoint[p].head.sequence = Last(monitorHistory[p])
 /\ witnessHead[p].sequence = Last(witnessHistory[p])
HeadInHistory(p, h) == \E i \in 1..Len(eventHistory[p]) : eventHistory[p][i].head = h

Init ==
 /\ head = [p \in Partitions |-> GenesisHead(p)]
 /\ monitorCheckpoint = [p \in Partitions |->
   [head |-> GenesisHead(p), proofDigest |-> "proof0", signers |-> ChosenMonitorQuorum]]
 /\ witnessHead = [p \in Partitions |-> GenesisHead(p)]
 /\ eventHistory = [p \in Partitions |-> <<GenesisEvent(p)>>]
 /\ monitorHistory = [p \in Partitions |-> <<12>>]
 /\ witnessHistory = [p \in Partitions |-> <<12>>]
 /\ requestLedger = [r \in RequestIds |-> NoReceipt]
 /\ freeze = [p \in Partitions |-> "OPEN"]
 /\ rotationAllowed = [p \in Partitions |-> p \in MonitorAvailable /\ p \in WitnessAvailable]
 /\ rotationAdmission = [p \in Partitions |-> NoRotationAdmission]
 /\ rootActivated = [p \in Partitions |-> FALSE]
 /\ rootActivationEvidence = [p \in Partitions |-> NoRotationAdmission]
 /\ pending = {}
 /\ outcome = [op \in OperationIds |-> "NOT_SUBMITTED"]
 /\ mutationCount = [op \in OperationIds |-> 0]
 /\ latestCommitOp = [p \in Partitions |-> NoOp]
 /\ commitAudit = [op \in OperationIds |-> NoCommitAudit]
 /\ partitionIncident = [p \in Partitions |-> "NONE"]

TypeOK ==
 /\ OperationKind \in [OperationIds -> {"ADVANCE", "ROTATE", "RECOVERY"}]
 /\ OperationPartition \in [OperationIds -> Partitions]
 /\ RequestIdFor \in [OperationIds -> RequestIds]
 /\ RequestDigestFor \in [OperationIds -> RequestDigests]
 /\ ExpectedHeadFor \in [OperationIds -> HeadType]
 /\ ExpectedProofFor \in [OperationIds -> ProofDigests]
 /\ CandidateVersionFor \in [OperationIds -> Nat]
 /\ CandidateDigestFor \in [OperationIds -> PayloadDigests]
 /\ AuthorityPinnedFor \in [OperationIds -> BOOLEAN]
 /\ SignatureValidFor \in [OperationIds -> BOOLEAN]
 /\ ScopeValidFor \in [OperationIds -> BOOLEAN]
 /\ PolicyValidFor \in [OperationIds -> BOOLEAN]
 /\ IndependenceValidFor \in [OperationIds -> BOOLEAN]
 /\ CandidateKeyIdFor \in [OperationIds -> CandidateKeyIds]
 /\ CandidateKeyStatusFor \in [OperationIds -> {"PREAUTHORIZED", "ACTIVE", "REVOKED"}]
 /\ RotationVersionFor \in [OperationIds -> Nat]
 /\ RotationDigestFor \in [OperationIds -> PayloadDigests]
 /\ EventDigestFor \in [OperationIds -> EventDigests]
 /\ ProofDigestFor \in [EventDigests -> ProofDigests]
 /\ head \in [Partitions -> HeadType]
 /\ monitorCheckpoint \in [Partitions -> CheckpointType]
 /\ witnessHead \in [Partitions -> HeadType]
 /\ \A p \in Partitions : eventHistory[p] \in Seq(EventType)
 /\ \A p \in Partitions : monitorHistory[p] \in Seq(Nat)
 /\ \A p \in Partitions : witnessHistory[p] \in Seq(Nat)
 /\ \A r \in RequestIds : requestLedger[r] \in ReceiptType
 /\ freeze \in [Partitions -> FreezeModes]
 /\ rotationAllowed \in [Partitions -> BOOLEAN]
 /\ \A p \in Partitions : rotationAdmission[p] \in RotationAdmissionType
 /\ rootActivated \in [Partitions -> BOOLEAN]
 /\ rootActivationEvidence \in [Partitions -> RotationAdmissionType]
 /\ ActivationAuthorizedPartitions \subseteq Partitions
 /\ pending \subseteq OperationIds
 /\ outcome \in [OperationIds -> OutcomeValues]
 /\ mutationCount \in [OperationIds -> {0, 1}]
 /\ latestCommitOp \in [Partitions -> (OperationIds \cup {NoOp})]
 /\ \A op \in OperationIds : commitAudit[op] \in CommitAuditType
 /\ partitionIncident \in [Partitions -> IncidentValues]

Submit(op) ==
 /\ op \in OperationIds
 /\ outcome[op] = "NOT_SUBMITTED"
 /\ pending' = pending \cup {op}
 /\ outcome' = [outcome EXCEPT ![op] = "PENDING"]
 /\ UNCHANGED <<head, monitorCheckpoint, witnessHead, eventHistory, monitorHistory,
   witnessHistory, requestLedger, freeze, rotationAllowed, rotationAdmission,
   rootActivated, rootActivationEvidence, mutationCount, latestCommitOp, commitAudit, partitionIncident>>

Reject(op, code) ==
 /\ pending' = pending \ {op}
 /\ outcome' = [outcome EXCEPT ![op] = code]
 /\ UNCHANGED <<head, monitorCheckpoint, witnessHead, eventHistory, monitorHistory,
   witnessHistory, requestLedger, freeze, rotationAllowed, rotationAdmission,
   rootActivated, rootActivationEvidence, mutationCount, latestCommitOp, commitAudit, partitionIncident>>

FreezeReject(op, code, mode) ==
 LET p == OperationPartition[op]
 IN
  /\ pending' = pending \ {op}
  /\ outcome' = [outcome EXCEPT ![op] = code]
  /\ freeze' = [freeze EXCEPT ![p] = IF freeze[p] = "OPEN" THEN mode ELSE freeze[p]]
  /\ rotationAllowed' = [rotationAllowed EXCEPT ![p] = FALSE]
  /\ rotationAdmission' = [rotationAdmission EXCEPT ![p] = NoRotationAdmission]
  /\ partitionIncident' = [partitionIncident EXCEPT ![p] = IF freeze[p] = "OPEN" THEN code ELSE partitionIncident[p]]
  /\ UNCHANGED <<head, monitorCheckpoint, witnessHead, eventHistory,
    monitorHistory, witnessHistory, requestLedger, rootActivated, rootActivationEvidence,
    mutationCount, latestCommitOp, commitAudit>>

ResolveExisting(op) ==
 LET rid == RequestIdFor[op]
     p == OperationPartition[op]
     receipt == requestLedger[rid]
 IN
  IF receipt.requestDigest # RequestDigestFor[op]
  THEN Reject(op, "REQUEST_ID_COLLISION")
  ELSE
   /\ pending' = pending \ {op}
   /\ outcome' = [outcome EXCEPT ![op] =
      IF freeze[p] = "FROZEN_UNWITNESSED" /\
         head[p].sequence = receipt.sequence /\
         head[p].eventDigest = receipt.eventDigest
      THEN "COMMITTED_UNWITNESSED"
      ELSE IF ExternalHeadsAgree(p) /\ ExternalFloor(p) > receipt.sequence
      THEN "COMMITTED_SUPERSEDED"
      ELSE IF freeze[p] = "OPEN" /\
              head[p] = monitorCheckpoint[p].head /\
              head[p] = witnessHead[p] /\
              head[p].sequence = receipt.sequence /\
              head[p].eventDigest = receipt.eventDigest
      THEN "IDEMPOTENT_RETRY"
      ELSE "FRESHNESS_PROOF_UNAVAILABLE"]
   /\ UNCHANGED <<head, monitorCheckpoint, witnessHead, eventHistory,
     monitorHistory, witnessHistory, requestLedger, freeze, rotationAllowed,
     rotationAdmission, rootActivated, rootActivationEvidence, mutationCount, latestCommitOp,
     commitAudit, partitionIncident>>

LocalCommit(op) ==
 LET p == OperationPartition[op]
     rid == RequestIdFor[op]
     oldHead == head[p]
     newHead == [oldHead EXCEPT
       !.version = CandidateVersionFor[op],
       !.payloadDigest = CandidateDigestFor[op],
       !.sequence = oldHead.sequence + 1,
       !.predecessorEventDigest = oldHead.eventDigest,
       !.eventDigest = EventDigestFor[op]]
 IN
  /\ pending' = pending \ {op}
  /\ head' = [head EXCEPT ![p] = newHead]
  /\ eventHistory' = [eventHistory EXCEPT ![p] =
      Append(@, [head |-> newHead, requestId |-> rid,
                 requestDigest |-> RequestDigestFor[op]])]
  /\ requestLedger' = [requestLedger EXCEPT ![rid] =
      [requestDigest |-> RequestDigestFor[op], eventDigest |-> newHead.eventDigest,
       bundleVersion |-> newHead.version, sequence |-> newHead.sequence]]
  /\ freeze' = [freeze EXCEPT ![p] = "FROZEN_UNWITNESSED"]
  /\ rotationAllowed' = [rotationAllowed EXCEPT ![p] = FALSE]
  /\ rotationAdmission' = [rotationAdmission EXCEPT ![p] = NoRotationAdmission]
  /\ outcome' = [outcome EXCEPT ![op] = "COMMITTED_UNWITNESSED"]
  /\ mutationCount' = [mutationCount EXCEPT ![op] = 1]
  /\ latestCommitOp' = [latestCommitOp EXCEPT ![p] = op]
  /\ commitAudit' = [commitAudit EXCEPT ![op] =
      [expectedHead |-> ExpectedHeadFor[op], expectedProof |-> ExpectedProofFor[op],
       previousHead |-> oldHead, previousProof |-> monitorCheckpoint[p].proofDigest,
       resultingHead |-> newHead]]
  /\ UNCHANGED <<monitorCheckpoint, witnessHead, monitorHistory, witnessHistory,
    rootActivated, rootActivationEvidence, partitionIncident>>

ApplyAdvance(op) ==
 LET p == OperationPartition[op]
     rid == RequestIdFor[op]
 IN
  IF requestLedger[rid] # NoReceipt THEN ResolveExisting(op)
  ELSE IF ~AuthorityPinnedFor[op] THEN Reject(op, "AUTHORITY_UNPINNED")
  ELSE IF ~SignatureValidFor[op] THEN Reject(op, "SIGNATURE_INVALID")
  ELSE IF ~ScopeValidFor[op] \/ ~PolicyValidFor[op] \/ ExpectedHeadFor[op].partition # p
       THEN Reject(op, "SCOPE_POLICY_MISMATCH")
  ELSE IF ~IndependenceValidFor[op] THEN Reject(op, "INDEPENDENCE_GATE_FAILED")
  ELSE IF CandidateKeyIdFor[op] \in RevokedKeys \/ CandidateKeyStatusFor[op] = "REVOKED"
       THEN Reject(op, "REVOKED_KEY_REJECTED")
  ELSE IF p \notin MonitorAvailable \/ p \notin WitnessAvailable
       THEN FreezeReject(op, "FLOOR_UNAVAILABLE", "FROZEN_FLOOR_UNAVAILABLE")
  ELSE IF head[p].sequence < Last(monitorHistory[p]) \/
          head[p].sequence < Last(witnessHistory[p]) \/
          monitorCheckpoint[p].head.sequence < Last(monitorHistory[p]) \/
          witnessHead[p].sequence < Last(witnessHistory[p])
       THEN FreezeReject(op, "ROLLBACK_DETECTED", "FROZEN_ROLLBACK")
  ELSE IF monitorCheckpoint[p].head.sequence = witnessHead[p].sequence /\
          monitorCheckpoint[p].head.eventDigest # witnessHead[p].eventDigest
       THEN FreezeReject(op, "DIVERGENCE", "FROZEN_DIVERGENT")
  ELSE IF ExpectedHeadFor[op] # head[p] \/ ExpectedProofFor[op] # monitorCheckpoint[p].proofDigest
       THEN Reject(op, "CAS_CONFLICT")
  ELSE IF monitorCheckpoint[p].head # head[p] \/ witnessHead[p] # head[p] \/ freeze[p] # "OPEN"
       THEN FreezeReject(op, "FRESHNESS_PROOF_UNAVAILABLE",
            IF freeze[p] = "OPEN" THEN "FROZEN_FRESHNESS_UNAVAILABLE" ELSE freeze[p])
  ELSE IF OperationKind[op] = "RECOVERY" /\ CandidateVersionFor[op] < head[p].version
       THEN FreezeReject(op, "RECOVERY_DECREMENT_REJECTED", "FROZEN_RECOVERY_INTEGRITY")
  ELSE IF CandidateVersionFor[op] < head[p].version
       THEN Reject(op, "VERSION_ROLLBACK")
  ELSE IF CandidateVersionFor[op] = head[p].version /\ CandidateDigestFor[op] = head[p].payloadDigest
       THEN Reject(op, "IDEMPOTENT")
  ELSE IF CandidateVersionFor[op] = head[p].version /\ CandidateDigestFor[op] # head[p].payloadDigest
       THEN FreezeReject(op, "VERSION_EQUIVOCATION", "FROZEN_EQUIVOCATION")
  ELSE IF CandidateVersionFor[op] > head[p].version /\ OperationKind[op] = "ADVANCE"
       THEN LocalCommit(op)
  ELSE Reject(op, "RECOVERY_DECREMENT_REJECTED")

ApplyRotation(op) ==
 LET p == OperationPartition[op]
 IN
  IF RotationVersionFor[op] # head[p].version \/ RotationDigestFor[op] # head[p].payloadDigest
  THEN Reject(op, "EXACT_HEAD_BINDING_REQUIRED")
  ELSE IF ~rotationAllowed[p] \/ freeze[p] # "OPEN" \/
          p \notin MonitorAvailable \/ p \notin WitnessAvailable \/
          monitorCheckpoint[p].head # head[p] \/ witnessHead[p] # head[p]
       THEN Reject(op, "FRESHNESS_PROOF_UNAVAILABLE")
  ELSE
   /\ pending' = pending \ {op}
   /\ outcome' = [outcome EXCEPT ![op] = "ACCEPTED"]
   /\ rotationAdmission' = [rotationAdmission EXCEPT ![p] =
       [bundleVersion |-> head[p].version, bundleDigest |-> head[p].payloadDigest,
        checkpointProofDigest |-> monitorCheckpoint[p].proofDigest]]
   /\ UNCHANGED <<head, monitorCheckpoint, witnessHead, eventHistory,
     monitorHistory, witnessHistory, requestLedger, freeze, rotationAllowed,
     rootActivated, rootActivationEvidence, mutationCount, latestCommitOp, commitAudit, partitionIncident>>

Apply(op) ==
 /\ op \in pending
 /\ IF OperationKind[op] = "ROTATE" THEN ApplyRotation(op) ELSE ApplyAdvance(op)

MonitorPublish(p) ==
 /\ p \in Partitions
 /\ p \in MonitorAvailable
 /\ freeze[p] = "FROZEN_UNWITNESSED"
 /\ monitorCheckpoint[p].head # head[p]
 /\ monitorCheckpoint' = [monitorCheckpoint EXCEPT ![p] =
    [head |-> head[p], proofDigest |-> ProofDigestFor[head[p].eventDigest],
     signers |-> ChosenMonitorQuorum]]
 /\ monitorHistory' = [monitorHistory EXCEPT ![p] = Append(@, head[p].sequence)]
 /\ UNCHANGED <<head, witnessHead, eventHistory, witnessHistory, requestLedger,
   freeze, rotationAllowed, rotationAdmission, rootActivated, rootActivationEvidence, pending, outcome,
   mutationCount, latestCommitOp, commitAudit, partitionIncident>>

WitnessPublish(p) ==
 /\ p \in Partitions
 /\ p \in WitnessAvailable
 /\ freeze[p] = "FROZEN_UNWITNESSED"
 /\ monitorCheckpoint[p].head = head[p]
 /\ witnessHead[p] # head[p]
 /\ witnessHead' = [witnessHead EXCEPT ![p] = head[p]]
 /\ witnessHistory' = [witnessHistory EXCEPT ![p] = Append(@, head[p].sequence)]
 /\ UNCHANGED <<head, monitorCheckpoint, eventHistory, monitorHistory,
   requestLedger, freeze, rotationAllowed, rotationAdmission, rootActivated, rootActivationEvidence,
   pending, outcome, mutationCount, latestCommitOp, commitAudit, partitionIncident>>

Reconcile(p) ==
 /\ p \in Partitions
 /\ freeze[p] = "FROZEN_UNWITNESSED"
 /\ monitorCheckpoint[p].head = head[p]
 /\ witnessHead[p] = head[p]
 /\ Cardinality(monitorCheckpoint[p].signers) >= QuorumSize
 /\ freeze' = [freeze EXCEPT ![p] = "OPEN"]
 /\ rotationAllowed' = [rotationAllowed EXCEPT ![p] = TRUE]
 /\ partitionIncident' = [partitionIncident EXCEPT ![p] = "NONE"]
 /\ outcome' = [outcome EXCEPT ![latestCommitOp[p]] = "ACCEPTED"]
 /\ UNCHANGED <<head, monitorCheckpoint, witnessHead, eventHistory,
   monitorHistory, witnessHistory, requestLedger, rotationAdmission,
   rootActivated, rootActivationEvidence, pending, mutationCount, latestCommitOp, commitAudit>>

RestoreLocal(p) ==
 /\ p \in Partitions
 /\ freeze[p] \in {"OPEN", "FROZEN_UNWITNESSED"}
 /\ head[p].sequence > GenesisHead(p).sequence
 /\ Last(monitorHistory[p]) > GenesisHead(p).sequence
 /\ Last(witnessHistory[p]) > GenesisHead(p).sequence
 /\ head' = [head EXCEPT ![p] = GenesisHead(p)]
 /\ freeze' = [freeze EXCEPT ![p] = "FROZEN_ROLLBACK"]
 /\ rotationAllowed' = [rotationAllowed EXCEPT ![p] = FALSE]
 /\ rotationAdmission' = [rotationAdmission EXCEPT ![p] = NoRotationAdmission]
 /\ partitionIncident' = [partitionIncident EXCEPT ![p] = "ROLLBACK_DETECTED"]
 /\ UNCHANGED <<monitorCheckpoint, witnessHead, eventHistory, monitorHistory,
   witnessHistory, requestLedger, rootActivated, rootActivationEvidence, pending, outcome,
   mutationCount, latestCommitOp, commitAudit>>

RestoreMonitorCheckpoint(p) ==
 /\ p \in Partitions
 /\ freeze[p] \in {"OPEN", "FROZEN_UNWITNESSED"}
 /\ Last(monitorHistory[p]) > GenesisHead(p).sequence
 /\ monitorCheckpoint' = [monitorCheckpoint EXCEPT ![p] =
    [head |-> GenesisHead(p), proofDigest |-> "proof0", signers |-> ChosenMonitorQuorum]]
 /\ freeze' = [freeze EXCEPT ![p] = "FROZEN_ROLLBACK"]
 /\ rotationAllowed' = [rotationAllowed EXCEPT ![p] = FALSE]
 /\ rotationAdmission' = [rotationAdmission EXCEPT ![p] = NoRotationAdmission]
 /\ partitionIncident' = [partitionIncident EXCEPT ![p] = "ROLLBACK_DETECTED"]
 /\ UNCHANGED <<head, witnessHead, eventHistory, monitorHistory, witnessHistory,
   requestLedger, rootActivated, rootActivationEvidence, pending, outcome, mutationCount,
   latestCommitOp, commitAudit>>

RestoreWitness(p) ==
 /\ p \in Partitions
 /\ freeze[p] \in {"OPEN", "FROZEN_UNWITNESSED"}
 /\ Last(witnessHistory[p]) > GenesisHead(p).sequence
 /\ witnessHead' = [witnessHead EXCEPT ![p] = GenesisHead(p)]
 /\ freeze' = [freeze EXCEPT ![p] = "FROZEN_ROLLBACK"]
 /\ rotationAllowed' = [rotationAllowed EXCEPT ![p] = FALSE]
 /\ rotationAdmission' = [rotationAdmission EXCEPT ![p] = NoRotationAdmission]
 /\ partitionIncident' = [partitionIncident EXCEPT ![p] = "ROLLBACK_DETECTED"]
 /\ UNCHANGED <<head, monitorCheckpoint, eventHistory, monitorHistory,
   witnessHistory, requestLedger, rootActivated, rootActivationEvidence, pending, outcome, mutationCount,
   latestCommitOp, commitAudit>>

InjectDivergence(p) ==
 /\ p \in Partitions
 /\ freeze[p] \in {"OPEN", "FROZEN_UNWITNESSED"}
 /\ monitorCheckpoint[p].head.sequence = witnessHead[p].sequence
 /\ monitorCheckpoint[p].head.eventDigest = witnessHead[p].eventDigest
 /\ witnessHead' = [witnessHead EXCEPT ![p] =
    [witnessHead[p] EXCEPT !.eventDigest = "conflict"]]
 /\ freeze' = [freeze EXCEPT ![p] = "FROZEN_DIVERGENT"]
 /\ rotationAllowed' = [rotationAllowed EXCEPT ![p] = FALSE]
 /\ rotationAdmission' = [rotationAdmission EXCEPT ![p] = NoRotationAdmission]
 /\ partitionIncident' = [partitionIncident EXCEPT ![p] = "DIVERGENCE"]
 /\ UNCHANGED <<head, monitorCheckpoint, eventHistory, monitorHistory,
   witnessHistory, requestLedger, rootActivated, rootActivationEvidence, pending, outcome, mutationCount,
   latestCommitOp, commitAudit>>

ActivateRoot(p) ==
 /\ p \in Partitions
 /\ ~rootActivated[p]
 /\ p \in ActivationAuthorizedPartitions
 /\ rotationAdmission[p] # NoRotationAdmission
 /\ rotationAllowed[p]
 /\ rotationAdmission[p].bundleVersion = head[p].version
 /\ rotationAdmission[p].bundleDigest = head[p].payloadDigest
 /\ rotationAdmission[p].checkpointProofDigest = monitorCheckpoint[p].proofDigest
 /\ rootActivated' = [rootActivated EXCEPT ![p] = TRUE]
 /\ rootActivationEvidence' = [rootActivationEvidence EXCEPT ![p] = rotationAdmission[p]]
 /\ UNCHANGED <<head, monitorCheckpoint, witnessHead, eventHistory,
   monitorHistory, witnessHistory, requestLedger, freeze, rotationAllowed,
   rotationAdmission, pending, outcome, mutationCount, latestCommitOp,
   commitAudit, partitionIncident>>

Next ==
 \/ \E op \in OperationIds : Submit(op)
 \/ \E op \in OperationIds : Apply(op)
 \/ \E p \in Partitions : MonitorPublish(p)
 \/ \E p \in Partitions : WitnessPublish(p)
 \/ \E p \in Partitions : Reconcile(p)
 \/ \E p \in Partitions : RestoreLocal(p)
 \/ \E p \in Partitions : RestoreMonitorCheckpoint(p)
 \/ \E p \in Partitions : RestoreWitness(p)
 \/ \E p \in Partitions : InjectDivergence(p)
 \/ \E p \in Partitions : ActivateRoot(p)

NextLiveness ==
 \/ \E op \in OperationIds : Submit(op)
 \/ \E op \in OperationIds : Apply(op)
 \/ \E p \in Partitions : MonitorPublish(p)
 \/ \E p \in Partitions : WitnessPublish(p)
 \/ \E p \in Partitions : Reconcile(p)
 \/ \E p \in Partitions : ActivateRoot(p)

SafetySpec == Init /\ [][Next]_vars
LivenessSpec ==
 /\ Init
 /\ [][NextLiveness]_vars
 /\ \A p \in Partitions :
     /\ WF_vars(MonitorPublish(p))
     /\ WF_vars(WitnessPublish(p))
     /\ WF_vars(Reconcile(p))
     /\ WF_vars(ActivateRoot(p))
 /\ \A op \in OperationIds : WF_vars(Submit(op))
 /\ \A op \in OperationIds : WF_vars(Apply(op))

EventuallyWitnessed ==
 \A p \in (MonitorAvailable \cap WitnessAvailable) :
  (freeze[p] = "FROZEN_UNWITNESSED") ~>
   (monitorCheckpoint[p].head = head[p] /\ witnessHead[p] = head[p])
EventuallyUnfrozen ==
 \A p \in (MonitorAvailable \cap WitnessAvailable) :
  (freeze[p] = "FROZEN_UNWITNESSED") ~> (freeze[p] = "OPEN")
ExactRetryTerminates ==
 \A op \in OperationIds :
  (op \in pending /\ requestLedger[RequestIdFor[op]] # NoReceipt) ~> (op \notin pending)
ExplicitActivationPathReachable ==
 <> \E p \in Partitions : rootActivated[p]

\* S-01 PartitionConfinement
PartitionConfinement == \A p \in Partitions : \A i \in 1..Len(eventHistory[p]) :
 eventHistory[p][i].head.partition = p
\* S-02 ExternalFloorsMonotonic
ExternalFloorsMonotonic == \A p \in Partitions :
 /\ NonDecreasing(monitorHistory[p]) /\ NonDecreasing(witnessHistory[p])
\* S-03 SequenceMonotonic
SequenceMonotonic == \A p \in Partitions :
 /\ monitorHistory[p][1] = 12 /\ witnessHistory[p][1] = 12
 /\ NonDecreasing(monitorHistory[p]) /\ NonDecreasing(witnessHistory[p])
\* S-04 EventChainIntegrity
EventChainIntegrity == \A p \in Partitions : \A i \in 2..Len(eventHistory[p]) :
 eventHistory[p][i].head.predecessorEventDigest = eventHistory[p][i-1].head.eventDigest
\* S-05 CompleteHeadCAS
CompleteHeadCAS == \A op \in OperationIds :
 commitAudit[op] = NoCommitAudit \/
 /\ commitAudit[op].expectedHead = commitAudit[op].previousHead
 /\ commitAudit[op].expectedProof = commitAudit[op].previousProof
 /\ commitAudit[op].resultingHead.sequence = commitAudit[op].previousHead.sequence + 1
 /\ commitAudit[op].resultingHead.predecessorEventDigest = commitAudit[op].previousHead.eventDigest
 /\ commitAudit[op].resultingHead.partition = commitAudit[op].previousHead.partition
\* S-06 SingleWinnerCAS
SingleWinnerCAS == \A op1 \in OperationIds : \A op2 \in OperationIds :
 op1 # op2 /\ commitAudit[op1] # NoCommitAudit /\ commitAudit[op2] # NoCommitAudit
 => commitAudit[op1].previousHead # commitAudit[op2].previousHead
\* S-07 RequestIdempotency
RequestIdempotency == \A op \in OperationIds :
 outcome[op] \in {"IDEMPOTENT", "IDEMPOTENT_RETRY", "COMMITTED_SUPERSEDED"}
 => mutationCount[op] = 0
SupersededReceiptStable == \A op \in OperationIds :
  outcome[op] # "COMMITTED_SUPERSEDED" \/
  /\ mutationCount[op] = 0
  /\ requestLedger[RequestIdFor[op]] # NoReceipt
  /\ requestLedger[RequestIdFor[op]].sequence < Last(monitorHistory[OperationPartition[op]])
  /\ requestLedger[RequestIdFor[op]].sequence < Last(witnessHistory[OperationPartition[op]])
\* S-08 RequestCollisionSafety
RequestCollisionSafety == \A op \in OperationIds :
 outcome[op] = "REQUEST_ID_COLLISION" => mutationCount[op] = 0
RetryNoMutation == RequestIdempotency /\ RequestCollisionSafety
\* S-09 EqualVersionDeterminism
EqualVersionDeterminism == \A op \in OperationIds :
 outcome[op] = "VERSION_EQUIVOCATION" =>
 /\ mutationCount[op] = 0
 /\ freeze[OperationPartition[op]] = "FROZEN_EQUIVOCATION"
\* S-10 UnwitnessedImpliesFrozen
UnwitnessedImpliesFrozen == \A p \in Partitions :
 freeze[p] = "FROZEN_UNWITNESSED" => ~rotationAllowed[p]
\* S-11 MonitorProofBinding
MonitorProofBinding == \A p \in Partitions :
 /\ monitorCheckpoint[p].head.partition = p
 /\ monitorCheckpoint[p].proofDigest = ProofDigestFor[monitorCheckpoint[p].head.eventDigest]
 /\ monitorCheckpoint[p].signers \subseteq MonitorMembers
 /\ Cardinality(monitorCheckpoint[p].signers) >= QuorumSize
\* S-12 NoFalseFreshness
NoFalseFreshness == \A p \in Partitions : rotationAllowed[p] =>
 /\ freeze[p] = "OPEN" /\ p \in MonitorAvailable /\ p \in WitnessAvailable
 /\ head[p] = monitorCheckpoint[p].head /\ head[p] = witnessHead[p]
 /\ monitorCheckpoint[p].proofDigest = ProofDigestFor[head[p].eventDigest]
 /\ Cardinality(monitorCheckpoint[p].signers) >= QuorumSize
\* S-13 RollbackFreeze
RollbackFreeze == \A p \in Partitions :
 (head[p].sequence < Last(monitorHistory[p]) \/ head[p].sequence < Last(witnessHistory[p]) \/
  monitorCheckpoint[p].head.sequence < Last(monitorHistory[p]) \/
  witnessHead[p].sequence < Last(witnessHistory[p]))
 => freeze[p] = "FROZEN_ROLLBACK" /\ ~rotationAllowed[p]
\* S-14 DivergenceFreeze
DivergenceFreeze == \A p \in Partitions :
 (monitorCheckpoint[p].head.sequence = witnessHead[p].sequence /\
  monitorCheckpoint[p].head.eventDigest # witnessHead[p].eventDigest)
 => freeze[p] = "FROZEN_DIVERGENT" /\ ~rotationAllowed[p]
\* S-15 RecoveryNonDecrement
RecoveryNonDecrement == \A op \in OperationIds :
 outcome[op] = "RECOVERY_DECREMENT_REJECTED" =>
 /\ mutationCount[op] = 0
 /\ freeze[OperationPartition[op]] = "FROZEN_RECOVERY_INTEGRITY"
\* S-16 RevokedKeyNoMutation
RevokedKeyNoMutation == \A op \in OperationIds :
 (CandidateKeyIdFor[op] \in RevokedKeys \/ CandidateKeyStatusFor[op] = "REVOKED")
 => mutationCount[op] = 0
\* S-17 NoImplicitTrustEnrollment
NoImplicitTrustEnrollment == \A op \in OperationIds :
 ~AuthorityPinnedFor[op] => mutationCount[op] = 0
\* S-18 RotationBindingExact
RotationBindingExact == \A p \in Partitions :
 rotationAdmission[p] = NoRotationAdmission \/
 /\ rotationAdmission[p].bundleVersion = head[p].version
 /\ rotationAdmission[p].bundleDigest = head[p].payloadDigest
 /\ rotationAdmission[p].checkpointProofDigest = monitorCheckpoint[p].proofDigest
 /\ rotationAllowed[p]
\* S-19 RootActivationRequiresExplicitAuthorization
RootActivationRequiresExplicitAuthorization == \A p \in Partitions : rootActivated[p] =>
 /\ p \in ActivationAuthorizedPartitions
 /\ rootActivationEvidence[p] # NoRotationAdmission
 /\ rootActivationEvidence[p].bundleVersion > 0
 /\ rootActivationEvidence[p].bundleDigest \in PayloadDigests
 /\ rootActivationEvidence[p].checkpointProofDigest \in ProofDigests
\* S-20 OutcomeDomain
OutcomeDomain == \A op \in OperationIds : outcome[op] \in OutcomeValues
\* S-21 RejectedNoMutation
RejectedNoMutation == \A op \in OperationIds :
 outcome[op] \in RejectedOutcomes => mutationCount[op] = 0
\* S-22 RequestReceiptMatchesEvent
RequestReceiptMatchesEvent == \A rid \in RequestIds :
 requestLedger[rid] = NoReceipt \/
 \E p \in Partitions : \E i \in 2..Len(eventHistory[p]) :
 /\ eventHistory[p][i].requestId = rid
 /\ eventHistory[p][i].requestDigest = requestLedger[rid].requestDigest
 /\ eventHistory[p][i].head.eventDigest = requestLedger[rid].eventDigest
 /\ eventHistory[p][i].head.version = requestLedger[rid].bundleVersion
 /\ eventHistory[p][i].head.sequence = requestLedger[rid].sequence

LocalHeadHistoryConsistent == \A p \in Partitions :
 IF freeze[p] = "FROZEN_ROLLBACK" THEN
  \E i \in 1..Len(eventHistory[p]) : eventHistory[p][i].head = head[p]
 ELSE head[p] = LastHead(p)
NoDuplicatePredecessor == \A p \in Partitions :
 \A i \in 2..Len(eventHistory[p]) : \A j \in 2..Len(eventHistory[p]) :
 i # j => eventHistory[p][i].head.predecessorEventDigest # eventHistory[p][j].head.predecessorEventDigest
ReceiptIdUnique == \A p1 \in Partitions : \A i1 \in 2..Len(eventHistory[p1]) :
 \A p2 \in Partitions : \A i2 \in 2..Len(eventHistory[p2]) :
 <<p1, i1>> # <<p2, i2>> => eventHistory[p1][i1].requestId # eventHistory[p2][i2].requestId
UnwitnessedNoAdmission == \A p \in Partitions :
 freeze[p] = "FROZEN_UNWITNESSED" => rotationAdmission[p] = NoRotationAdmission
RollbackHeadIsKnown == \A p \in Partitions :
 freeze[p] = "FROZEN_ROLLBACK" =>
 \E i \in 1..Len(eventHistory[p]) : eventHistory[p][i].head = head[p]
DivergenceIncident == \A p \in Partitions :
 freeze[p] = "FROZEN_DIVERGENT" => partitionIncident[p] = "DIVERGENCE"

=============================================================================
