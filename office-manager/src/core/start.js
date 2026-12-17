  } // end of lightningStep()

  // ---------- start ----------
  // Under node (the tests) there is no page: hand out the parts that need none, and stop.
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) {
      module.exports = {
        VERSION: VERSION, CLIPS: CLIPS, PRACTICE: PRACTICE,
        tc: tc, isoDate: isoDate, t12: t12, usDate: usDate,
        parseVob: parseVob, parsePrescreen: parsePrescreen, textToLines: textToLines, pickContract: pickContract, idKind: idKind,
        isStraightMedicaid: isStraightMedicaid, programType: programType, requestedProgram: requestedProgram, programRule: programRule,
        CONTRACTS: CONTRACTS, ruleProgram: ruleProgram, isOutpatient: isOutpatient, OP_SUB: OP_SUB, OP_LABEL: OP_LABEL,
        samePerson: samePerson, dayBefore: dayBefore, chatMessage: chatMessage, checkInsuranceChange: checkInsuranceChange,
        evaluateChart: evaluateChart, pdfText: pdfText,
        parsePayerRows: parsePayerRows, parsePayerView: parsePayerView, parseEmergency: parseEmergency,
        pickPrimaryDiagnosis: pickPrimaryDiagnosis, parseConsents: parseConsents, pickNextAppointment: pickNextAppointment,
        leftPage: leftPage,
        mcAbsence: mcAbsence, mcAbsenceText: mcAbsenceText, mcPrevWeekday: mcPrevWeekday, mcStatus: mcStatus, mcAwayBefore: mcAwayBefore, mcCleanReason: mcCleanReason, mcHoliday: mcHoliday, MC_REASONS: MC_REASONS,
        attNameKey: attNameKey, attShort: attShort, attProgram: attProgram, parseEnrolledRows: parseEnrolledRows, parseAttendedRows: parseAttendedRows, pickSessions: pickSessions, parseSessionRoster: parseSessionRoster, joinAttendance: joinAttendance, admissionStartedAfter: admissionStartedAfter, ATT_PROGRAMS: ATT_PROGRAMS,
        practiceOn: practiceOn, guard: guard, isWrite: isWrite, savesWhenOpened: savesWhenOpened, fieldNames: fieldNames, chotFetch: chotFetch, press: press, guardOpen: guardOpen
      };
    }
    return;
  }
  if (location.hostname === 'restaurabh.sharepoint.com') { sharepointLetter(); return; }
  if (location.hostname === 'chtc.lightningstep.com') lightningStep();
})();
