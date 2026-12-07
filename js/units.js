// 每個單元指向獨立題庫；尚未有資料的單元保持 dataUrl: null。
export const SUBJECTS = [
    {
        id: "algorithm", name: "演算法", available: true, defaultUnit: "u10",
        units: [
            { id: "u2", name: "U2", questionCount: 63, dataUrl: "../data/questions.json" },
            { id: "u3", name: "U3", questionCount: 62, dataUrl: "../data/algorithm-u3.json" },
            { id: "u4", name: "U4", questionCount: 60, dataUrl: "../data/algorithm-u4.json" },
            { id: "u5", name: "U5", questionCount: 60, dataUrl: "../data/algorithm-u5.json" },
            { id: "u6", name: "U6", questionCount: 74, dataUrl: "../data/algorithm-u6.json" },
            { id: "u7", name: "U7", topic: "選擇問題與順序統計", questionCount: 60, dataUrl: "../data/algorithm-u7.json" },
            { id: "u8", name: "U8", topic: "基本資料結構", questionCount: 60, dataUrl: "../data/algorithm-u8.json" },
            { id: "u9", name: "U9", topic: "雜湊表", questionCount: 60, dataUrl: "../data/algorithm-u9.json" },
            { id: "u10", name: "U10", topic: "動態規劃", questionCount: 60, dataUrl: "../data/algorithm-u10.json" },
            { id: "u11", name: "U11", topic: "貪婪演算法", questionCount: 60, dataUrl: "../data/algorithm-u11.json" }
        ]
    },
    { id: "os", name: "作業系統", available: true, defaultUnit: "u8", units: [
        { id: "u2", name: "U2", questionCount: 82, dataUrl: "../data/os-u2.json" },
        { id: "u3", name: "U3", questionCount: 294, dataUrl: "../data/os-u3.json" },
        { id: "u4", name: "U4", questionCount: 147, dataUrl: "../data/os-u4.json" },
        { id: "u5", name: "U5", questionCount: 127, dataUrl: "../data/os-u5.json" },
        { id: "u6", name: "U6", questionCount: 234, dataUrl: "../data/os-u6.json" },
        { id: "u7", name: "U7", topic: "程序同步", questionCount: 197, dataUrl: "../data/os-u7.json" },
        { id: "u8", name: "U8", topic: "死結", questionCount: 180, dataUrl: "../data/os-u8.json" },
        { id: "u9", name: "U9", topic: "主記憶體管理", questionCount: 147, dataUrl: "../data/os-u9.json" },
        { id: "u10", name: "U10", topic: "虛擬記憶體", questionCount: 150, dataUrl: "../data/os-u10.json" },
    ] }
];

export function getUnit(subjectId, unitId) {
    const subject = SUBJECTS.find(item => item.id === subjectId && item.available);
    return subject?.units.find(item => item.id === unitId && (item.dataUrl || item.sharedOnly));
}

// Only pass published counts on the public page; collaborators may pass their private registry.
export function mergeCollaborationUnits(rows) {
    for (const row of rows) {
        const subject = SUBJECTS.find(s => s.id === row.subject_id);
        if (!subject || !/^u(?:[2-9]|[1-9][0-9]{1,2})$/.test(row.unit_id)) continue;
        if (!subject.units.some(u => u.id === row.unit_id))
            subject.units.push({id:row.unit_id,name:row.unit_id.toUpperCase(),questionCount:0,dataUrl:null,sharedOnly:true});
        subject.units.sort((a,b) => Number(a.id.slice(1))-Number(b.id.slice(1)));
    }
}
